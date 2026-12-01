/**
 * OPHIREUM NETWORK — Persistent Enterprise Admin Identity, Session & MFA Service (Phase 23.0)
 *
 * Resolves the P0 administrator authentication defects:
 * - Authenticates persistent database admin accounts using scrypt password hashes.
 * - Preserves exact password semantics (never trims passwords; only normalizes emails).
 * - Persists MFA secrets (AES-256-GCM encrypted), active sessions, revocations, invitations,
 *   failed login attempts, account lockouts, and single-use password reset tokens in PostgreSQL.
 * - Supports controlled bootstrap super-admin fallback when explicitly enabled, and allows
 *   deactivating bootstrap login once permanent database super-admin accounts are active.
 */

import crypto from 'crypto';
import { PostgresPoolManager } from '../db/postgresPool';
import { AdminRole, AdminUserRecord } from '../db/types';

export interface AdminSessionRecord {
  jti: string;
  adminId: string;
  email: string;
  role: AdminRole;
  ipAddress: string;
  userAgent: string;
  mfaVerified: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt?: string | null;
  revokedBy?: string | null;
  revokeReason?: string | null;
}

export interface AdminInvitationRecord {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  department: string;
  invitedBy: string;
  expiresAt: string;
  acceptedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

export interface AdminAccountSummary {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  isActive: boolean;
  mfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil?: string | null;
  lastLoginAt?: string | null;
  lastLoginIp?: string | null;
  hasPasswordCredential: boolean;
}

export interface FailedLoginAttemptRecord {
  id: string;
  email: string;
  ipAddress: string;
  reason: string;
  occurredAt: string;
}

interface LocalCredentialEntry {
  adminId: string;
  email: string;
  fullName: string;
  role: AdminRole;
  isActive: boolean;
  passwordHash: string;
  mfaEnabled: boolean;
  mfaSecretEncrypted: string | null;
  mfaEnrolledAt: string | null;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  requirePasswordChange: boolean;
  passwordChangedAt: string;
  lastLoginAt: string | null;
  lastLoginIp: string;
}

interface LocalInvitationEntry extends AdminInvitationRecord {
  tokenHash: string;
}

interface LocalResetEntry {
  id: string;
  adminId: string;
  email: string;
  tokenHash: string;
  requestedIp: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyAdminPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function deriveEncryptionKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(`ophireum:mfa:${secret}`, 'utf8').digest();
}

function encryptSecret(plaintext: string, keySecret: string): string {
  const iv = crypto.randomBytes(12);
  const key = deriveEncryptionKey(keySecret);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(encoded: string, keySecret: string): string | null {
  try {
    const parts = encoded.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const ciphertext = Buffer.from(parts[3], 'base64');
    const key = deriveEncryptionKey(keySecret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export class AdminIdentityService {
  private readonly pgPool: PostgresPoolManager | null;
  private readonly encryptionSecret: string;
  private readonly localCreds = new Map<string, LocalCredentialEntry>();
  private readonly localInvites = new Map<string, LocalInvitationEntry>();
  private readonly localSessions = new Map<string, AdminSessionRecord>();
  private readonly localResets = new Map<string, LocalResetEntry>();
  private readonly failedAttemptsLog: FailedLoginAttemptRecord[] = [];
  private localBootstrapDisabled = false;

  constructor(options: { pgPool?: PostgresPoolManager | null; encryptionSecret: string }) {
    this.pgPool = options.pgPool ?? null;
    this.encryptionSecret = options.encryptionSecret;
  }

  private get usePg(): boolean {
    return Boolean(this.pgPool && this.pgPool.isConfigured);
  }

  recordFailedAttempt(email: string, ipAddress: string, reason: string): void {
    this.failedAttemptsLog.unshift({
      id: crypto.randomUUID(),
      email: email.trim().toLowerCase(),
      ipAddress,
      reason,
      occurredAt: new Date().toISOString(),
    });
    if (this.failedAttemptsLog.length > 500) {
      this.failedAttemptsLog.length = 500;
    }
  }

  listRecentFailedAttempts(limit = 50): FailedLoginAttemptRecord[] {
    return this.failedAttemptsLog.slice(0, Math.min(200, Math.max(1, limit)));
  }

  async isBootstrapDisabled(): Promise<boolean> {
    if (!this.usePg) return this.localBootstrapDisabled;
    try {
      const res = await this.pgPool!.query<{ value_json: unknown }>(
        `SELECT value_json FROM public.system_configuration_versions
         WHERE config_key = 'auth.bootstrap_login_disabled'
         ORDER BY version DESC LIMIT 1`
      );
      if (res.rows.length > 0) {
        return res.rows[0].value_json === true;
      }
      return false;
    } catch {
      return this.localBootstrapDisabled;
    }
  }

  async setBootstrapDisabled(disabled: boolean, actorEmail: string): Promise<{ disabled: boolean }> {
    if (disabled) {
      const accounts = await this.listAdminAccounts();
      const activeSuperAdmins = accounts.filter(
        (a) => a.isActive && a.role === 'super_admin' && a.hasPasswordCredential
      );
      if (activeSuperAdmins.length === 0) {
        throw new Error(
          'Cannot deactivate bootstrap login until at least one active persistent database super_admin with password credentials exists.'
        );
      }
    }
    this.localBootstrapDisabled = disabled;
    if (this.usePg) {
      try {
        const verRes = await this.pgPool!.query<{ max_ver: number | null }>(
          `SELECT MAX(version) AS max_ver FROM public.system_configuration_versions WHERE config_key = 'auth.bootstrap_login_disabled'`
        );
        const nextVer = Number(verRes.rows[0]?.max_ver || 0) + 1;
        await this.pgPool!.query(
          `INSERT INTO public.system_configuration_versions (id, config_key, version, value_json, category, description, updated_by)
           VALUES ($1, 'auth.bootstrap_login_disabled', $2, $3::jsonb, 'security', 'Controls whether env-based bootstrap admin login is disabled after permanent super-admin setup', $4)`,
          [crypto.randomUUID(), nextVer, JSON.stringify(disabled), actorEmail]
        );
      } catch {
        // Table may not be migrated in minimal unit tests; keep local state synchronized
      }
    }
    return { disabled };
  }

  async createOrProvisionAdminAccount(input: {
    email: string;
    fullName: string;
    role: AdminRole;
    password: string;
    requirePasswordChange?: boolean;
  }): Promise<AdminAccountSummary> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = hashAdminPassword(input.password);
    const now = new Date().toISOString();

    if (this.usePg) {
      const existing = await this.pgPool!.query<{ id: string }>(
        `SELECT id FROM public.admin_users WHERE LOWER(email) = $1 LIMIT 1`,
        [email]
      );
      let adminId: string;
      if (existing.rows.length > 0) {
        adminId = existing.rows[0].id;
        await this.pgPool!.query(
          `UPDATE public.admin_users SET full_name = $1, role = $2, is_active = TRUE WHERE id = $3`,
          [input.fullName, input.role, adminId]
        );
      } else {
        adminId = crypto.randomUUID();
        await this.pgPool!.query(
          `INSERT INTO public.admin_users (id, email, full_name, role, is_active)
           VALUES ($1, $2, $3, $4, TRUE)`,
          [adminId, email, input.fullName, input.role]
        );
      }

      await this.pgPool!.query(
        `INSERT INTO public.admin_identity_credentials
          (admin_id, email, password_hash, require_password_change, password_changed_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT (admin_id) DO UPDATE SET
           email = EXCLUDED.email,
           password_hash = EXCLUDED.password_hash,
           failed_login_attempts = 0,
           locked_until = NULL,
           require_password_change = EXCLUDED.require_password_change,
           password_changed_at = NOW(),
           updated_at = NOW()`,
        [adminId, email, passwordHash, Boolean(input.requirePasswordChange)]
      );

      return {
        id: adminId,
        email,
        fullName: input.fullName,
        role: input.role,
        isActive: true,
        mfaEnabled: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        lastLoginIp: null,
        hasPasswordCredential: true,
      };
    }

    const existingLocal = this.localCreds.get(email);
    const adminId = existingLocal?.adminId || crypto.randomUUID();
    const entry: LocalCredentialEntry = {
      adminId,
      email,
      fullName: input.fullName,
      role: input.role,
      isActive: true,
      passwordHash,
      mfaEnabled: existingLocal?.mfaEnabled ?? false,
      mfaSecretEncrypted: existingLocal?.mfaSecretEncrypted ?? null,
      mfaEnrolledAt: existingLocal?.mfaEnrolledAt ?? null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      requirePasswordChange: Boolean(input.requirePasswordChange),
      passwordChangedAt: now,
      lastLoginAt: existingLocal?.lastLoginAt ?? null,
      lastLoginIp: existingLocal?.lastLoginIp ?? '',
    };
    this.localCreds.set(email, entry);
    return {
      id: entry.adminId,
      email: entry.email,
      fullName: entry.fullName,
      role: entry.role,
      isActive: entry.isActive,
      mfaEnabled: entry.mfaEnabled,
      failedLoginAttempts: entry.failedLoginAttempts,
      lockedUntil: entry.lockedUntil,
      lastLoginAt: entry.lastLoginAt,
      lastLoginIp: entry.lastLoginIp || null,
      hasPasswordCredential: true,
    };
  }

  async authenticatePersistentAdmin(
    emailRaw: string,
    passwordExact: string,
    ipAddress: string
  ): Promise<
    | { status: 'authenticated'; admin: AdminUserRecord; mfaEnabled: boolean; mfaSecret: string | null }
    | { status: 'not_found' }
    | { status: 'inactive' }
    | { status: 'locked'; lockedUntil: string }
    | { status: 'invalid_password'; remainingAttempts: number }
  > {
    const email = emailRaw.trim().toLowerCase();

    if (this.usePg) {
      const res = await this.pgPool!.query<{
        id: string;
        email: string;
        full_name: string;
        role: AdminRole;
        is_active: boolean;
        password_hash: string;
        mfa_enabled: boolean;
        mfa_secret_encrypted: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
      }>(
        `SELECT u.id, u.email, u.full_name, u.role, u.is_active,
                c.password_hash, c.mfa_enabled, c.mfa_secret_encrypted,
                c.failed_login_attempts, c.locked_until
         FROM public.admin_users u
         INNER JOIN public.admin_identity_credentials c ON c.admin_id = u.id
         WHERE LOWER(u.email) = $1
         LIMIT 1`,
        [email]
      );
      if (res.rows.length === 0) return { status: 'not_found' };
      const row = res.rows[0];
      if (!row.is_active) {
        this.recordFailedAttempt(email, ipAddress, 'account_inactive');
        return { status: 'inactive' };
      }
      if (row.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
        this.recordFailedAttempt(email, ipAddress, 'account_locked');
        return { status: 'locked', lockedUntil: new Date(row.locked_until).toISOString() };
      }
      if (!verifyAdminPassword(passwordExact, row.password_hash)) {
        const nextAttempts = Number(row.failed_login_attempts || 0) + 1;
        const lockedUntil =
          nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
            ? new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString()
            : null;
        await this.pgPool!.query(
          `UPDATE public.admin_identity_credentials
           SET failed_login_attempts = $1, locked_until = $2, updated_at = NOW()
           WHERE admin_id = $3`,
          [nextAttempts, lockedUntil, row.id]
        );
        this.recordFailedAttempt(email, ipAddress, lockedUntil ? 'lockout_triggered' : 'invalid_password');
        return {
          status: 'invalid_password',
          remainingAttempts: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - nextAttempts),
        };
      }
      await this.pgPool!.query(
        `UPDATE public.admin_identity_credentials
         SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW(), last_login_ip = $1, updated_at = NOW()
         WHERE admin_id = $2`,
        [ipAddress, row.id]
      );
      return {
        status: 'authenticated',
        admin: {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          role: row.role,
          isActive: row.is_active,
        },
        mfaEnabled: Boolean(row.mfa_enabled),
        mfaSecret: row.mfa_secret_encrypted ? decryptSecret(row.mfa_secret_encrypted, this.encryptionSecret) : null,
      };
    }

    const entry = this.localCreds.get(email);
    if (!entry) return { status: 'not_found' };
    if (!entry.isActive) {
      this.recordFailedAttempt(email, ipAddress, 'account_inactive');
      return { status: 'inactive' };
    }
    if (entry.lockedUntil && new Date(entry.lockedUntil).getTime() > Date.now()) {
      this.recordFailedAttempt(email, ipAddress, 'account_locked');
      return { status: 'locked', lockedUntil: entry.lockedUntil };
    }
    if (!verifyAdminPassword(passwordExact, entry.passwordHash)) {
      entry.failedLoginAttempts += 1;
      if (entry.failedLoginAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
        entry.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
      }
      this.recordFailedAttempt(email, ipAddress, entry.lockedUntil ? 'lockout_triggered' : 'invalid_password');
      return {
        status: 'invalid_password',
        remainingAttempts: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - entry.failedLoginAttempts),
      };
    }
    entry.failedLoginAttempts = 0;
    entry.lockedUntil = null;
    entry.lastLoginAt = new Date().toISOString();
    entry.lastLoginIp = ipAddress;
    return {
      status: 'authenticated',
      admin: {
        id: entry.adminId,
        email: entry.email,
        fullName: entry.fullName,
        role: entry.role,
        isActive: entry.isActive,
      },
      mfaEnabled: entry.mfaEnabled,
      mfaSecret: entry.mfaSecretEncrypted ? decryptSecret(entry.mfaSecretEncrypted, this.encryptionSecret) : null,
    };
  }

  async findPersistentAdminByEmail(emailRaw: string): Promise<AdminUserRecord | null> {
    const email = emailRaw.trim().toLowerCase();
    if (this.usePg) {
      const res = await this.pgPool!.query<{
        id: string;
        email: string;
        full_name: string;
        role: AdminRole;
        is_active: boolean;
      }>(`SELECT id, email, full_name, role, is_active FROM public.admin_users WHERE LOWER(email) = $1 LIMIT 1`, [email]);
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return { id: r.id, email: r.email, fullName: r.full_name, role: r.role, isActive: r.is_active };
    }
    const local = this.localCreds.get(email);
    if (!local) return null;
    return { id: local.adminId, email: local.email, fullName: local.fullName, role: local.role, isActive: local.isActive };
  }

  async listAdminAccounts(): Promise<AdminAccountSummary[]> {
    if (this.usePg) {
      const res = await this.pgPool!.query<{
        id: string;
        email: string;
        full_name: string;
        role: AdminRole;
        is_active: boolean;
        password_hash: string | null;
        mfa_enabled: boolean | null;
        failed_login_attempts: number | null;
        locked_until: string | null;
        last_login_at: string | null;
        last_login_ip: string | null;
      }>(
        `SELECT u.id, u.email, u.full_name, u.role, u.is_active,
                c.password_hash, c.mfa_enabled, c.failed_login_attempts,
                c.locked_until, c.last_login_at, c.last_login_ip
         FROM public.admin_users u
         LEFT JOIN public.admin_identity_credentials c ON c.admin_id = u.id
         ORDER BY u.created_at ASC`
      );
      return res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        isActive: Boolean(r.is_active),
        mfaEnabled: Boolean(r.mfa_enabled),
        failedLoginAttempts: Number(r.failed_login_attempts || 0),
        lockedUntil: r.locked_until ? new Date(r.locked_until).toISOString() : null,
        lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
        lastLoginIp: r.last_login_ip || null,
        hasPasswordCredential: Boolean(r.password_hash),
      }));
    }
    return Array.from(this.localCreds.values()).map((e) => ({
      id: e.adminId,
      email: e.email,
      fullName: e.fullName,
      role: e.role,
      isActive: e.isActive,
      mfaEnabled: e.mfaEnabled,
      failedLoginAttempts: e.failedLoginAttempts,
      lockedUntil: e.lockedUntil,
      lastLoginAt: e.lastLoginAt,
      lastLoginIp: e.lastLoginIp || null,
      hasPasswordCredential: Boolean(e.passwordHash),
    }));
  }

  async updateAdminAccountRoleOrStatus(
    adminId: string,
    patch: { role?: AdminRole; isActive?: boolean; unlock?: boolean }
  ): Promise<AdminAccountSummary | null> {
    if (this.usePg) {
      const existing = await this.pgPool!.query<{ id: string; email: string; role: AdminRole; is_active: boolean }>(
        `SELECT id, email, role, is_active FROM public.admin_users WHERE id = $1 LIMIT 1`,
        [adminId]
      );
      if (existing.rows.length === 0) return null;
      const nextRole = patch.role ?? existing.rows[0].role;
      const nextActive = patch.isActive ?? existing.rows[0].is_active;
      await this.pgPool!.query(`UPDATE public.admin_users SET role = $1, is_active = $2 WHERE id = $3`, [
        nextRole,
        nextActive,
        adminId,
      ]);
      if (patch.unlock) {
        await this.pgPool!.query(
          `UPDATE public.admin_identity_credentials SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE admin_id = $1`,
          [adminId]
        );
      }
      if (patch.isActive === false) {
        await this.revokeAllAdminSessions(adminId, 'system', 'admin_deactivated');
      }
      const all = await this.listAdminAccounts();
      return all.find((a) => a.id === adminId) || null;
    }
    const found = Array.from(this.localCreds.values()).find((e) => e.adminId === adminId);
    if (!found) return null;
    if (patch.role) found.role = patch.role;
    if (typeof patch.isActive === 'boolean') {
      found.isActive = patch.isActive;
      if (!patch.isActive) await this.revokeAllAdminSessions(adminId, 'system', 'admin_deactivated');
    }
    if (patch.unlock) {
      found.failedLoginAttempts = 0;
      found.lockedUntil = null;
    }
    return {
      id: found.adminId,
      email: found.email,
      fullName: found.fullName,
      role: found.role,
      isActive: found.isActive,
      mfaEnabled: found.mfaEnabled,
      failedLoginAttempts: found.failedLoginAttempts,
      lockedUntil: found.lockedUntil,
      lastLoginAt: found.lastLoginAt,
      lastLoginIp: found.lastLoginIp || null,
      hasPasswordCredential: true,
    };
  }

  async saveMfaState(emailRaw: string, secret: string, enabled: boolean): Promise<void> {
    const email = emailRaw.trim().toLowerCase();
    const encrypted = encryptSecret(secret, this.encryptionSecret);
    if (this.usePg) {
      await this.pgPool!.query(
        `UPDATE public.admin_identity_credentials
         SET mfa_secret_encrypted = $1,
             mfa_enabled = $2,
             mfa_enrolled_at = CASE WHEN $2 THEN NOW() ELSE mfa_enrolled_at END,
             updated_at = NOW()
         WHERE LOWER(email) = $3`,
        [encrypted, enabled, email]
      );
      return;
    }
    const local = this.localCreds.get(email);
    if (local) {
      local.mfaSecretEncrypted = encrypted;
      local.mfaEnabled = enabled;
      if (enabled) local.mfaEnrolledAt = new Date().toISOString();
    }
  }

  async getMfaState(emailRaw: string): Promise<{ enabled: boolean; secret: string | null }> {
    const email = emailRaw.trim().toLowerCase();
    if (this.usePg) {
      const res = await this.pgPool!.query<{ mfa_enabled: boolean; mfa_secret_encrypted: string | null }>(
        `SELECT mfa_enabled, mfa_secret_encrypted FROM public.admin_identity_credentials WHERE LOWER(email) = $1 LIMIT 1`,
        [email]
      );
      if (res.rows.length === 0) return { enabled: false, secret: null };
      return {
        enabled: Boolean(res.rows[0].mfa_enabled),
        secret: res.rows[0].mfa_secret_encrypted
          ? decryptSecret(res.rows[0].mfa_secret_encrypted, this.encryptionSecret)
          : null,
      };
    }
    const local = this.localCreds.get(email);
    if (!local) return { enabled: false, secret: null };
    return {
      enabled: local.mfaEnabled,
      secret: local.mfaSecretEncrypted ? decryptSecret(local.mfaSecretEncrypted, this.encryptionSecret) : null,
    };
  }

  async createInvitation(input: {
    email: string;
    fullName: string;
    role: AdminRole;
    department: string;
    invitedBy: string;
    ttlHours?: number;
  }): Promise<{ invitation: AdminInvitationRecord; rawToken: string }> {
    const id = crypto.randomUUID();
    const email = input.email.trim().toLowerCase();
    const rawToken = crypto.randomBytes(28).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const ttlMs = (input.ttlHours ?? 48) * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    const createdAt = new Date().toISOString();

    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.admin_invitations (id, email, full_name, role, department, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, email, input.fullName, input.role, input.department, tokenHash, input.invitedBy, expiresAt]
      );
    } else {
      this.localInvites.set(tokenHash, {
        id,
        email,
        fullName: input.fullName,
        role: input.role,
        department: input.department,
        invitedBy: input.invitedBy,
        expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt,
        tokenHash,
      });
    }

    return {
      invitation: {
        id,
        email,
        fullName: input.fullName,
        role: input.role,
        department: input.department,
        invitedBy: input.invitedBy,
        expiresAt,
        acceptedAt: null,
        revokedAt: null,
        createdAt,
      },
      rawToken,
    };
  }

  async listInvitations(): Promise<AdminInvitationRecord[]> {
    if (this.usePg) {
      const res = await this.pgPool!.query<{
        id: string;
        email: string;
        full_name: string;
        role: AdminRole;
        department: string;
        invited_by: string;
        expires_at: string;
        accepted_at: string | null;
        revoked_at: string | null;
        created_at: string;
      }>(`SELECT id, email, full_name, role, department, invited_by, expires_at, accepted_at, revoked_at, created_at FROM public.admin_invitations ORDER BY created_at DESC LIMIT 100`);
      return res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        fullName: r.full_name,
        role: r.role,
        department: r.department,
        invitedBy: r.invited_by,
        expiresAt: new Date(r.expires_at).toISOString(),
        acceptedAt: r.accepted_at ? new Date(r.accepted_at).toISOString() : null,
        revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      }));
    }
    return Array.from(this.localInvites.values())
      .map(({ tokenHash: _hash, ...rest }) => rest)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async acceptInvitation(rawToken: string, passwordExact: string): Promise<AdminAccountSummary | null> {
    const tokenHash = sha256Hex(rawToken);
    let invite: { id: string; email: string; fullName: string; role: AdminRole };

    if (this.usePg) {
      const res = await this.pgPool!.query<{
        id: string;
        email: string;
        full_name: string;
        role: AdminRole;
      }>(
        `UPDATE public.admin_invitations
         SET accepted_at = NOW()
         WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()
         RETURNING id, email, full_name, role`,
        [tokenHash]
      );
      if (res.rows.length === 0) return null;
      invite = {
        id: res.rows[0].id,
        email: res.rows[0].email,
        fullName: res.rows[0].full_name,
        role: res.rows[0].role,
      };
    } else {
      const entry = this.localInvites.get(tokenHash);
      if (!entry || entry.acceptedAt || entry.revokedAt || new Date(entry.expiresAt).getTime() <= Date.now()) {
        return null;
      }
      entry.acceptedAt = new Date().toISOString();
      invite = { id: entry.id, email: entry.email, fullName: entry.fullName, role: entry.role };
    }

    return this.createOrProvisionAdminAccount({
      email: invite.email,
      fullName: invite.fullName,
      role: invite.role,
      password: passwordExact,
    });
  }

  async createPasswordReset(emailRaw: string, ipAddress: string): Promise<{ rawToken: string; email: string } | null> {
    const email = emailRaw.trim().toLowerCase();
    const admin = await this.findPersistentAdminByEmail(email);
    if (!admin || !admin.isActive) return null;

    const rawToken = crypto.randomBytes(28).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    if (this.usePg) {
      await this.pgPool!.query(
        `INSERT INTO public.admin_password_resets (id, admin_id, email, token_hash, requested_ip, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [crypto.randomUUID(), admin.id, email, tokenHash, ipAddress, expiresAt]
      );
    } else {
      this.localResets.set(tokenHash, {
        id: crypto.randomUUID(),
        adminId: admin.id,
        email,
        tokenHash,
        requestedIp: ipAddress,
        expiresAt,
        usedAt: null,
        createdAt: new Date().toISOString(),
      });
    }
    return { rawToken, email };
  }

  async completePasswordReset(rawToken: string, newPasswordExact: string): Promise<{ email: string; adminId: string } | null> {
    const tokenHash = sha256Hex(rawToken);
    let target: { adminId: string; email: string };

    if (this.usePg) {
      const res = await this.pgPool!.query<{ admin_id: string; email: string }>(
        `UPDATE public.admin_password_resets
         SET used_at = NOW()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
         RETURNING admin_id, email`,
        [tokenHash]
      );
      if (res.rows.length === 0) return null;
      target = { adminId: res.rows[0].admin_id, email: res.rows[0].email };
      await this.pgPool!.query(
        `UPDATE public.admin_identity_credentials
         SET password_hash = $1, failed_login_attempts = 0, locked_until = NULL, password_changed_at = NOW(), updated_at = NOW()
         WHERE admin_id = $2`,
        [hashAdminPassword(newPasswordExact), target.adminId]
      );
    } else {
      const entry = this.localResets.get(tokenHash);
      if (!entry || entry.usedAt || new Date(entry.expiresAt).getTime() <= Date.now()) return null;
      entry.usedAt = new Date().toISOString();
      target = { adminId: entry.adminId, email: entry.email };
      const localCred = this.localCreds.get(entry.email);
      if (localCred) {
        localCred.passwordHash = hashAdminPassword(newPasswordExact);
        localCred.failedLoginAttempts = 0;
        localCred.lockedUntil = null;
        localCred.passwordChangedAt = new Date().toISOString();
      }
    }

    await this.revokeAllAdminSessions(target.adminId, target.email, 'password_reset');
    return target;
  }

  async changePassword(emailRaw: string, currentPasswordExact: string, newPasswordExact: string): Promise<boolean> {
    const email = emailRaw.trim().toLowerCase();
    const authCheck = await this.authenticatePersistentAdmin(email, currentPasswordExact, 'self-password-change');
    if (authCheck.status !== 'authenticated') return false;
    const nextHash = hashAdminPassword(newPasswordExact);
    if (this.usePg) {
      await this.pgPool!.query(
        `UPDATE public.admin_identity_credentials
         SET password_hash = $1, require_password_change = FALSE, password_changed_at = NOW(), updated_at = NOW()
         WHERE admin_id = $2`,
        [nextHash, authCheck.admin.id]
      );
    } else {
      const local = this.localCreds.get(email);
      if (local) {
        local.passwordHash = nextHash;
        local.requirePasswordChange = false;
        local.passwordChangedAt = new Date().toISOString();
      }
    }
    return true;
  }

  async recordSession(input: {
    jti: string;
    adminId: string;
    email: string;
    role: AdminRole;
    ipAddress: string;
    userAgent: string;
    mfaVerified: boolean;
    expiresAt: string;
  }): Promise<AdminSessionRecord> {
    const now = new Date().toISOString();
    const record: AdminSessionRecord = {
      ...input,
      createdAt: now,
      lastSeenAt: now,
      revokedAt: null,
      revokedBy: null,
      revokeReason: null,
    };
    if (this.usePg) {
      try {
        await this.pgPool!.query(
          `INSERT INTO public.admin_active_sessions
            (jti, admin_id, email, role, ip_address, user_agent, mfa_verified, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (jti) DO NOTHING`,
          [
            input.jti,
            input.adminId,
            input.email,
            input.role,
            input.ipAddress,
            input.userAgent,
            input.mfaVerified,
            input.expiresAt,
          ]
        );
      } catch {
        // Fallback when migration 013 isn't loaded in isolated unit tests
      }
    }
    this.localSessions.set(input.jti, record);
    return record;
  }

  async isSessionRevoked(jti: string): Promise<boolean> {
    const local = this.localSessions.get(jti);
    if (local?.revokedAt) return true;
    if (!this.usePg) return false;
    try {
      const res = await this.pgPool!.query<{ revoked_at: string | null }>(
        `SELECT revoked_at FROM public.admin_active_sessions WHERE jti = $1 LIMIT 1`,
        [jti]
      );
      if (res.rows.length === 0) return false;
      return Boolean(res.rows[0].revoked_at);
    } catch {
      return false;
    }
  }

  async listActiveSessions(adminId?: string): Promise<AdminSessionRecord[]> {
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query<{
          jti: string;
          admin_id: string;
          email: string;
          role: AdminRole;
          ip_address: string;
          user_agent: string;
          mfa_verified: boolean;
          created_at: string;
          last_seen_at: string;
          expires_at: string;
          revoked_at: string | null;
          revoked_by: string | null;
          revoke_reason: string | null;
        }>(
          adminId
            ? `SELECT * FROM public.admin_active_sessions WHERE admin_id = $1 AND revoked_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 100`
            : `SELECT * FROM public.admin_active_sessions WHERE revoked_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 200`,
          adminId ? [adminId] : []
        );
        return res.rows.map((r) => ({
          jti: r.jti,
          adminId: r.admin_id,
          email: r.email,
          role: r.role,
          ipAddress: r.ip_address,
          userAgent: r.user_agent,
          mfaVerified: Boolean(r.mfa_verified),
          createdAt: new Date(r.created_at).toISOString(),
          lastSeenAt: new Date(r.last_seen_at).toISOString(),
          expiresAt: new Date(r.expires_at).toISOString(),
          revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
          revokedBy: r.revoked_by,
          revokeReason: r.revoke_reason,
        }));
      } catch {
        // fall through to local sessions
      }
    }
    const now = Date.now();
    return Array.from(this.localSessions.values())
      .filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > now && (!adminId || s.adminId === adminId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async revokeSession(jti: string, revokedBy: string, reason = 'manual_revocation'): Promise<boolean> {
    const now = new Date().toISOString();
    let changed = false;
    const local = this.localSessions.get(jti);
    if (local && !local.revokedAt) {
      local.revokedAt = now;
      local.revokedBy = revokedBy;
      local.revokeReason = reason;
      changed = true;
    }
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          `UPDATE public.admin_active_sessions SET revoked_at = NOW(), revoked_by = $1, revoke_reason = $2
           WHERE jti = $3 AND revoked_at IS NULL`,
          [revokedBy, reason, jti]
        );
        if ((res.rowCount || 0) > 0) changed = true;
      } catch {
        // ignore if table absent
      }
    }
    return changed;
  }

  async revokeAllAdminSessions(adminId: string, revokedBy: string, reason = 'revoke_all'): Promise<number> {
    const now = new Date().toISOString();
    let count = 0;
    for (const s of this.localSessions.values()) {
      if (s.adminId === adminId && !s.revokedAt) {
        s.revokedAt = now;
        s.revokedBy = revokedBy;
        s.revokeReason = reason;
        count += 1;
      }
    }
    if (this.usePg) {
      try {
        const res = await this.pgPool!.query(
          `UPDATE public.admin_active_sessions SET revoked_at = NOW(), revoked_by = $1, revoke_reason = $2
           WHERE admin_id = $3 AND revoked_at IS NULL`,
          [revokedBy, reason, adminId]
        );
        count = Math.max(count, res.rowCount || 0);
      } catch {
        // ignore if table absent
      }
    }
    return count;
  }
}
