/**
 * OPHIREUM NETWORK — Staging & Production External Provider Configuration Validator (Phases 29 & 50)
 * Inspects environment readiness without ever exposing secret values.
 * Supports Native Railway PostgreSQL (DATABASE_URL) AND Supabase during controlled transition.
 * Enforces live_payments_enabled = false safety posture and deferred merchant onboarding rules.
 */

import { resolveConfiguredDatabaseProvider } from './db/postgresPool';

export interface ProviderReadinessItem {
  id: string;
  name: string;
  category: 'infrastructure' | 'ai' | 'communications' | 'payments';
  status: 'configured' | 'sandbox_ready' | 'unconfigured' | 'deferred_merchant_onboarding' | 'locked_off';
  requiredForStaging: boolean;
  missingEnvVars: string[];
  notes: string;
}

export interface ConfigValidationDiagnostics {
  valid: boolean;
  malformedEnvVarNames: string[];
  invalidNumericEnvVars: Array<{ name: string; issue: string }>;
  missingMandatoryProductionVars: string[];
}

export interface SystemReadinessReport {
  environment: string;
  databaseProvider: 'postgres' | 'supabase' | 'local_dev';
  livePaymentsEnabled: false;
  stagingReady: boolean;
  checkedAt: string;
  configDiagnostics: ConfigValidationDiagnostics;
  providers: ProviderReadinessItem[];
}

const VALID_ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const NUMERIC_ENV_RULES: Array<{
  name: string;
  min: number;
  max: number;
  integer?: boolean;
}> = [
  { name: 'AI_MAX_TOKENS_PER_REQUEST', min: 256, max: 128_000, integer: true },
  { name: 'AI_DAILY_SPEND_CAP_USD', min: 0, max: 1_000_000 },
  { name: 'AI_MONTHLY_SPEND_CAP_USD', min: 0, max: 10_000_000 },
  { name: 'AI_MAX_CONCURRENT_EXECUTIONS', min: 1, max: 200, integer: true },
  { name: 'PG_POOL_MAX', min: 1, max: 200, integer: true },
  { name: 'PG_IDLE_TIMEOUT_MS', min: 1_000, max: 600_000, integer: true },
  { name: 'PG_CONNECTION_TIMEOUT_MS', min: 500, max: 60_000, integer: true },
  { name: 'PG_STATEMENT_TIMEOUT_MS', min: 500, max: 300_000, integer: true },
  { name: 'PG_SLOW_QUERY_MS', min: 10, max: 60_000, integer: true },
];

export function validateEnvironmentConfiguration(
  env: NodeJS.ProcessEnv = process.env
): ConfigValidationDiagnostics {
  const malformedEnvVarNames: string[] = [];
  for (const key of Object.keys(env)) {
    if (!VALID_ENV_KEY_PATTERN.test(key) || /^https?:\/\//i.test(key)) {
      malformedEnvVarNames.push(key);
    }
  }

  const invalidNumericEnvVars: Array<{ name: string; issue: string }> = [];
  for (const rule of NUMERIC_ENV_RULES) {
    const raw = env[rule.name];
    if (raw === undefined || raw.trim() === '') continue;
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed)) {
      invalidNumericEnvVars.push({ name: rule.name, issue: 'must be a finite number' });
    } else if (rule.integer && !Number.isInteger(parsed)) {
      invalidNumericEnvVars.push({ name: rule.name, issue: 'must be an integer' });
    } else if (parsed < rule.min || parsed > rule.max) {
      invalidNumericEnvVars.push({
        name: rule.name,
        issue: `must be between ${rule.min} and ${rule.max}`,
      });
    }
  }

  const missingMandatoryProductionVars: string[] = [];
  const hasDb =
    isPresentIn(env, 'DATABASE_URL') ||
    (isPresentIn(env, 'SUPABASE_URL') && isPresentIn(env, 'SUPABASE_SERVICE_ROLE_KEY'));
  if (!hasDb) {
    missingMandatoryProductionVars.push('DATABASE_URL');
  }
  for (const secretName of ['ADMIN_SESSION_SECRET', 'PORTAL_SIGNING_SECRET', 'MFA_ENCRYPTION_KEY']) {
    if (!isPresentIn(env, secretName)) {
      missingMandatoryProductionVars.push(secretName);
    }
  }

  return {
    valid: malformedEnvVarNames.length === 0 && invalidNumericEnvVars.length === 0,
    malformedEnvVarNames,
    invalidNumericEnvVars,
    missingMandatoryProductionVars,
  };
}

function isPresentIn(env: NodeJS.ProcessEnv, name: string): boolean {
  const val = (env[name] || '').trim();
  if (!val) return false;
  if (
    val.includes('your-') ||
    val.includes('replace-with') ||
    val === 'changeme' ||
    val.includes('postgres://user:pass@host')
  ) {
    return false;
  }
  return true;
}

function isPresent(name: string): boolean {
  return isPresentIn(process.env, name);
}

function isAnyPresent(names: string[]): boolean {
  return names.some((n) => isPresent(n));
}

function missingOf(vars: string[]): string[] {
  return vars.filter((v) => !isPresent(v));
}

export function evaluateSystemReadiness(): SystemReadinessReport {
  const databaseProvider = resolveConfiguredDatabaseProvider();
  const hasNativePg = isPresent('DATABASE_URL');
  const hasSupabase = missingOf(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']).length === 0;
  const configDiagnostics = validateEnvironmentConfiguration(process.env);

  const dbProviderItem: ProviderReadinessItem =
    databaseProvider === 'postgres'
      ? {
          id: 'railway_postgres',
          name: 'Native Railway PostgreSQL (DATABASE_URL)',
          category: 'infrastructure',
          requiredForStaging: true,
          missingEnvVars: hasNativePg ? [] : ['DATABASE_URL'],
          status: hasNativePg ? 'configured' : 'unconfigured',
          notes:
            'Primary durable database backend using pg connection pool, migrations 000–010, advisory migration locking, durable AI governance, and transaction-scoped RLS.',
        }
      : {
          id: 'supabase_postgres',
          name: 'Supabase PostgreSQL + Auth + Storage',
          category: 'infrastructure',
          requiredForStaging: true,
          missingEnvVars: missingOf(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']),
          status: hasSupabase ? 'configured' : 'unconfigured',
          notes: 'Required when DATABASE_PROVIDER=supabase or DATABASE_URL is not configured.',
        };

  const xenditMissing: string[] = [];
  if (!isPresent('XENDIT_SECRET_KEY_TEST')) xenditMissing.push('XENDIT_SECRET_KEY_TEST');
  if (!isAnyPresent(['XENDIT_WEBHOOK_TOKEN_TEST', 'XENDIT_WEBHOOK_SECRET', 'XENDIT_CALLBACK_TOKEN'])) {
    xenditMissing.push('XENDIT_WEBHOOK_TOKEN_TEST');
  }

  const paypalMissing: string[] = [];
  if (!isPresent('PAYPAL_CLIENT_ID_SANDBOX')) paypalMissing.push('PAYPAL_CLIENT_ID_SANDBOX');
  if (!isPresent('PAYPAL_CLIENT_SECRET_SANDBOX')) paypalMissing.push('PAYPAL_CLIENT_SECRET_SANDBOX');
  if (!isAnyPresent(['PAYPAL_WEBHOOK_SECRET_SANDBOX', 'PAYPAL_WEBHOOK_SECRET'])) {
    paypalMissing.push('PAYPAL_WEBHOOK_SECRET_SANDBOX');
  }

  const mayaMissing: string[] = [];
  if (!isAnyPresent(['MAYA_PUBLIC_KEY_SANDBOX', 'MAYA_PUBLIC_KEY_TEST'])) {
    mayaMissing.push('MAYA_PUBLIC_KEY_SANDBOX');
  }
  if (!isAnyPresent(['MAYA_SECRET_KEY_SANDBOX', 'MAYA_SECRET_KEY_TEST'])) {
    mayaMissing.push('MAYA_SECRET_KEY_SANDBOX');
  }
  if (!isAnyPresent(['MAYA_WEBHOOK_SECRET_SANDBOX', 'MAYA_WEBHOOK_SECRET_TEST', 'MAYA_WEBHOOK_SECRET'])) {
    mayaMissing.push('MAYA_WEBHOOK_SECRET_SANDBOX');
  }

  const providers: ProviderReadinessItem[] = [
    dbProviderItem,
    {
      id: 'security_secrets',
      name: 'Session, Portal & MFA Cryptographic Keys',
      category: 'infrastructure',
      requiredForStaging: true,
      missingEnvVars: missingOf(['ADMIN_SESSION_SECRET', 'PORTAL_SIGNING_SECRET', 'MFA_ENCRYPTION_KEY']),
      status:
        missingOf(['ADMIN_SESSION_SECRET', 'PORTAL_SIGNING_SECRET', 'MFA_ENCRYPTION_KEY']).length === 0
          ? 'configured'
          : 'unconfigured',
      notes: 'Supports zero-downtime MFA key rotation via optional MFA_ENCRYPTION_KEY_PREVIOUS.',
    },
    {
      id: 'gemini_ai',
      name: 'Gemini AI (gemini-4-hydrogen, gemini-4-neon, gemini-3.8-live, gemini-3.5-transcribe, gemini-3.8-flash-lite-tts, gemini-embedding-2)',
      category: 'ai',
      requiredForStaging: true,
      missingEnvVars: missingOf(['GEMINI_API_KEY']),
      status: isPresent('GEMINI_API_KEY') ? 'configured' : 'unconfigured',
      notes: 'Server-side only via @google/genai; never exposed to browser bundles.',
    },
    {
      id: 'resend_email',
      name: 'Resend Transactional Email & Svix Webhooks',
      category: 'communications',
      requiredForStaging: true,
      missingEnvVars: missingOf(['RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET']),
      status: missingOf(['RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET']).length === 0 ? 'configured' : 'unconfigured',
      notes: 'Requires verified SPF/DKIM/DMARC sender domain for ophireummultimedia.com.',
    },
    {
      id: 'google_calendar',
      name: 'Google Calendar Consultation Sync',
      category: 'communications',
      requiredForStaging: false,
      missingEnvVars: missingOf(['GOOGLE_SERVICE_ACCOUNT_JSON', 'GOOGLE_CALENDAR_ID']),
      status:
        missingOf(['GOOGLE_SERVICE_ACCOUNT_JSON', 'GOOGLE_CALENDAR_ID']).length === 0
          ? 'configured'
          : 'unconfigured',
      notes: 'Unconfigured appointments remain honestly in pending_review status.',
    },
    {
      id: 'xendit_sandbox',
      name: 'Xendit Sandbox Gateway',
      category: 'payments',
      requiredForStaging: false,
      missingEnvVars: xenditMissing,
      status: xenditMissing.length === 0 ? 'sandbox_ready' : 'unconfigured',
      notes: 'Sandbox only; live charges remain hard-locked off.',
    },
    {
      id: 'paypal_sandbox',
      name: 'PayPal Sandbox Gateway',
      category: 'payments',
      requiredForStaging: false,
      missingEnvVars: paypalMissing,
      status: paypalMissing.length === 0 ? 'sandbox_ready' : 'unconfigured',
      notes: 'Sandbox only; live charges remain hard-locked off.',
    },
    {
      id: 'maya_sandbox',
      name: 'Maya Sandbox Gateway',
      category: 'payments',
      requiredForStaging: false,
      missingEnvVars: mayaMissing,
      status: mayaMissing.length === 0 ? 'sandbox_ready' : 'unconfigured',
      notes: 'Sandbox only; live charges remain hard-locked off.',
    },
    {
      id: 'paymongo_gotyme',
      name: 'PayMongo & GoTyme Bank',
      category: 'payments',
      requiredForStaging: false,
      missingEnvVars: [],
      status: 'deferred_merchant_onboarding',
      notes: 'Intentionally disabled pending authorized Philippine merchant onboarding.',
    },
    {
      id: 'live_payments_lock',
      name: 'Production Live Payments Safety Lock',
      category: 'payments',
      requiredForStaging: false,
      missingEnvVars: [],
      status: 'locked_off',
      notes: 'Hard-locked to live_payments_enabled = false until explicit Owner production cutover authorization.',
    },
  ];

  const stagingReady =
    configDiagnostics.valid &&
    providers
      .filter((p) => p.requiredForStaging)
      .every((p) => p.status === 'configured' || p.status === 'sandbox_ready');

  return {
    environment: process.env.NODE_ENV || 'development',
    databaseProvider,
    livePaymentsEnabled: false,
    stagingReady,
    checkedAt: new Date().toISOString(),
    configDiagnostics,
    providers,
  };
}
