#!/usr/bin/env node
/**
 * OPHIREUM NETWORK — Executable-SQL Security Gate Scanner (Master Recovery 15.0)
 *
 * Scans SQL migrations under a target directory (default: `supabase`) by stripping
 * SQL line comments (`-- ...`) and block comments (`/* ... * /`) while respecting
 * single-quoted string literals and dollar-quoted blocks (`$$...$$`).
 *
 * Fails non-zero on ANY executable occurrence of:
 *   1. Permissive RLS policy: `USING (true)`
 *   2. Permissive RLS write check: `WITH CHECK (true)`
 *   3. Hardcoded live payments toggle: `live_payments_enabled = true` or `live_payments_enabled ... DEFAULT true`
 */

import fs from 'node:fs';
import path from 'node:path';

/**
 * Strips SQL comments while preserving line breaks so line numbers remain exact,
 * and preserving single-quoted strings and dollar-quoted string literals.
 */
export function stripSqlCommentsPreservingLines(sql) {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

    // Single-quoted SQL string literal (handles '' escapes)
    if (ch === "'") {
      out += ch;
      i += 1;
      while (i < len) {
        const c = sql[i];
        out += c;
        i += 1;
        if (c === "'") {
          if (i < len && sql[i] === "'") {
            out += sql[i];
            i += 1;
          } else {
            break;
          }
        }
      }
      continue;
    }

    // Dollar-quoted SQL string literal ($tag$...$tag$)
    if (ch === '$') {
      const rest = sql.slice(i);
      const tagMatch = rest.match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const endIdx = sql.indexOf(tag, i + tag.length);
        if (endIdx !== -1) {
          out += sql.slice(i, endIdx + tag.length);
          i = endIdx + tag.length;
          continue;
        }
      }
    }

    // Single-line SQL comment: -- ... \n
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Block SQL comment: /* ... */ (supports PostgreSQL nested block comments)
    if (ch === '/' && next === '*') {
      let depth = 1;
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === '/' && sql[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          if (sql[i] === '\n') out += '\n';
          i += 1;
        }
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

const UNCONDITIONAL_TAUTOLOGY =
  '(?:\\(*\\s*(?:true|not\\s+false|1\\s*=\\s*1|\'t\'\\s*::\\s*bool(?:ean)?|true\\s*::\\s*bool(?:ean)?)\\s*\\)*|[^;\\n]*\\bOR\\s+\\(*\\s*(?:true|not\\s+false|1\\s*=\\s*1)\\s*\\)*)';

const FORBIDDEN_RULES = [
  {
    id: 'RLS_PERMISSIVE_USING_TRUE',
    label: 'Permissive unconditional RLS USING (...) policy',
    regex: new RegExp(`\\bUSING\\s*\\(\\s*${UNCONDITIONAL_TAUTOLOGY}\\s*\\)`, 'gi'),
  },
  {
    id: 'RLS_PERMISSIVE_WITH_CHECK_TRUE',
    label: 'Permissive unconditional RLS WITH CHECK (...) policy',
    regex: new RegExp(`\\bWITH\\s+CHECK\\s*\\(\\s*${UNCONDITIONAL_TAUTOLOGY}\\s*\\)`, 'gi'),
  },
  {
    id: 'LIVE_PAYMENTS_ENABLED_TRUE',
    label: 'Hardcoded live_payments_enabled = true / DEFAULT true',
    regex: /\blive_payments_enabled\s*(?:=|BOOLEAN\s+NOT\s+NULL\s+DEFAULT|BOOLEAN\s+DEFAULT|DEFAULT)\s*true\b/gi,
  },
];

function collectSqlFiles(targetDir) {
  const results = [];
  if (!fs.existsSync(targetDir)) return results;
  const stat = fs.statSync(targetDir);
  if (stat.isFile()) {
    if (targetDir.endsWith('.sql')) results.push(targetDir);
    return results;
  }
  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSqlFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.sql')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

export function scanSqlDirectory(targetDir) {
  const files = collectSqlFiles(targetDir);
  const violations = [];

  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const executableSql = stripSqlCommentsPreservingLines(raw);
    const lines = executableSql.split('\n');

    for (const rule of FORBIDDEN_RULES) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(executableSql)) !== null) {
        const upToMatch = executableSql.slice(0, match.index);
        const lineNumber = upToMatch.split('\n').length;
        const snippet = (lines[lineNumber - 1] || '').trim().slice(0, 140);
        violations.push({
          file: filePath,
          line: lineNumber,
          ruleId: rule.id,
          label: rule.label,
          match: match[0],
          snippet,
        });
      }
    }
  }

  return { filesScanned: files.length, files, violations };
}

function main() {
  const targetArg = process.argv[2] || 'supabase';
  const targetPath = path.resolve(process.cwd(), targetArg);

  if (!fs.existsSync(targetPath)) {
    console.error(`[SQL-SECURITY-GATE] FAILED: Target path not found: ${targetArg}`);
    process.exit(1);
  }

  const result = scanSqlDirectory(targetPath);
  if (result.filesScanned === 0) {
    console.error(`[SQL-SECURITY-GATE] FAILED: No .sql files found under ${targetArg}`);
    process.exit(1);
  }

  if (result.violations.length > 0) {
    console.error(`[SQL-SECURITY-GATE] FAILED: Found ${result.violations.length} forbidden executable SQL policy/toggle violation(s):`);
    for (const v of result.violations) {
      const rel = path.relative(process.cwd(), v.file);
      console.error(`  - ${rel}:${v.line} [${v.ruleId}] ${v.label}: "${v.match}" -> ${v.snippet}`);
    }
    process.exit(1);
  }

  console.log(
    `[SQL-SECURITY-GATE] PASSED: Scanned ${result.filesScanned} SQL file(s) under ${targetArg}; 0 executable USING (true), WITH CHECK (true), or live_payments_enabled=true violations.`
  );
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  main();
}
