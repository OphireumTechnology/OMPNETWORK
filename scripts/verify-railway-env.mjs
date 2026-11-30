#!/usr/bin/env node
/**
 * OPHIREUM NETWORK — Railway Environment & Packaging Preflight Verifier
 *
 * Traces and prevents:
 *  1. Railway Railpack / BuildKit "secret https not found" failures caused by
 *     URL-shaped or non-POSIX environment variable names (e.g., pasting
 *     "https://ophireummultimedia.com" into a Railway variable KEY field).
 *  2. Bun lockfile collisions (bun.lock / bun.lockb) or missing package-lock.json.
 *  3. Invalid numeric governance or PostgreSQL pool environment variables.
 *  4. Misconfigured railway.json builder (requires explicit DOCKERFILE -> Dockerfile.railway).
 *
 * SECURITY: Never prints any environment variable VALUE — only key names and diagnostic codes.
 */

import fs from 'node:fs';
import path from 'node:path';

const POSIX_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const NUMERIC_VAR_BOUNDS = [
  { name: 'AI_DAILY_SPEND_CAP_USD', min: 0.01, max: 100000, integer: false },
  { name: 'AI_MONTHLY_SPEND_CAP_USD', min: 0.01, max: 1000000, integer: false },
  { name: 'AI_MAX_CONCURRENT_EXECUTIONS', min: 1, max: 500, integer: true },
  { name: 'AI_MAX_TOKENS_PER_REQUEST', min: 256, max: 128000, integer: true },
  { name: 'PG_POOL_MAX', min: 1, max: 200, integer: true },
  { name: 'PG_IDLE_TIMEOUT_MS', min: 1000, max: 600000, integer: true },
  { name: 'PG_CONNECT_TIMEOUT_MS', min: 1000, max: 120000, integer: true },
];

export function parseEnvFileKeysAndValues(content) {
  const entries = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) {
      // Bare line such as "https://ophireummultimedia.com" with no "="
      entries[line] = '';
    } else {
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim();
      entries[key] = val;
    }
  }
  return entries;
}

export function auditRailwayEnvironment(envMap, rootDir = process.cwd()) {
  const issues = [];
  const malformedEnvKeys = [];
  const invalidNumericVars = [];

  for (const key of Object.keys(envMap)) {
    if (!key) continue;
    if (/^https?:\/\//i.test(key) || key.includes('://')) {
      malformedEnvKeys.push({
        name: key.slice(0, 64),
        code: 'RAILWAY_SECRET_URL_KEY_DEFECT',
        remediation:
          'Remove URL-shaped variable key from Railway Variables and assign the URL as the VALUE of FRONTEND_URL, PUBLIC_APP_URL, or ALLOWED_ORIGINS.',
      });
    } else if (!POSIX_ENV_KEY_RE.test(key)) {
      malformedEnvKeys.push({
        name: key.slice(0, 64),
        code: 'INVALID_POSIX_ENV_KEY',
        remediation: 'Rename variable key to match ^[A-Za-z_][A-Za-z0-9_]*$.',
      });
    }
  }

  for (const spec of NUMERIC_VAR_BOUNDS) {
    const raw = envMap[spec.name];
    if (raw === undefined || String(raw).trim() === '') continue;
    const num = Number(String(raw).trim());
    if (!Number.isFinite(num) || (spec.integer && !Number.isInteger(num)) || num < spec.min || num > spec.max) {
      invalidNumericVars.push({
        name: spec.name,
        code: 'INVALID_NUMERIC_ENV_VAR',
        expected: `${spec.integer ? 'integer' : 'number'} in [${spec.min}, ${spec.max}]`,
      });
    }
  }

  const bunLockExists =
    fs.existsSync(path.join(rootDir, 'bun.lock')) || fs.existsSync(path.join(rootDir, 'bun.lockb'));
  if (bunLockExists) {
    issues.push({
      code: 'CONFLICTING_BUN_LOCKFILE',
      message: 'bun.lock or bun.lockb detected in repository root; delete it to enforce deterministic npm builds.',
    });
  }

  const packageLockPath = path.join(rootDir, 'package-lock.json');
  const packageLockExists = fs.existsSync(packageLockPath);
  if (!packageLockExists) {
    issues.push({
      code: 'MISSING_PACKAGE_LOCK',
      message: 'package-lock.json is required for Dockerfile.railway npm ci builds.',
    });
  }

  const dockerfileExists = fs.existsSync(path.join(rootDir, 'Dockerfile.railway'));
  if (!dockerfileExists) {
    issues.push({
      code: 'MISSING_DOCKERFILE_RAILWAY',
      message: 'Dockerfile.railway is missing from repository root.',
    });
  }

  let railwayBuilder = 'missing';
  let railwayDockerfilePath = null;
  const railwayJsonPath = path.join(rootDir, 'railway.json');
  if (fs.existsSync(railwayJsonPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(railwayJsonPath, 'utf8'));
      railwayBuilder = cfg?.build?.builder || 'unspecified';
      railwayDockerfilePath = cfg?.build?.dockerfilePath || null;
      if (railwayBuilder !== 'DOCKERFILE' || railwayDockerfilePath !== 'Dockerfile.railway') {
        issues.push({
          code: 'RAILWAY_BUILDER_NOT_DOCKERFILE',
          message: `railway.json must configure builder="DOCKERFILE" and dockerfilePath="Dockerfile.railway" (found builder=${railwayBuilder}, dockerfilePath=${railwayDockerfilePath}).`,
        });
      }
    } catch {
      issues.push({
        code: 'INVALID_RAILWAY_JSON',
        message: 'railway.json is not valid JSON.',
      });
    }
  } else {
    issues.push({
      code: 'MISSING_RAILWAY_JSON',
      message: 'railway.json is missing from repository root.',
    });
  }

  const ok = malformedEnvKeys.length === 0 && invalidNumericVars.length === 0 && issues.length === 0;
  return {
    ok,
    checkedAt: new Date().toISOString(),
    railwayBuilder,
    railwayDockerfilePath,
    packageLockExists,
    bunLockExists,
    dockerfileExists,
    malformedEnvKeys,
    invalidNumericVars,
    issues,
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCli) {
  const args = process.argv.slice(2);
  let envMap = { ...process.env };
  const envFileIdx = args.indexOf('--env-file');
  if (envFileIdx !== -1 && args[envFileIdx + 1]) {
    const filePath = path.resolve(args[envFileIdx + 1]);
    const content = fs.readFileSync(filePath, 'utf8');
    envMap = parseEnvFileKeysAndValues(content);
  }
  const result = auditRailwayEnvironment(envMap, process.cwd());
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
