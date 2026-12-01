import { asyncRoute } from '../asyncRoute';
/**
 * OPHIREUM NETWORK — Enterprise Admin Command Center Routes (Master Development 23.0–35.0)
 *
 * Mounts cleanly under `/api/admin` alongside existing adminRoutes.ts:
 * - Phase 23: Persistent DB Admin Identity, Invitations, Password Recovery, Active Sessions & Bootstrap Deactivation
 * - Phase 24: Database-Driven Product, Service & Pricing PIM (CRUD, Visibility, History, Rollback)
 * - Phase 25: Client Lifecycle Controls (Approve, Suspend, Reinstate, Terminate, Revoke Sessions, Resend Verification)
 * - Phase 26: Corporate Inbound Inbox, Branded Replies, Durable Admin Notifications
 * - Phase 27: Corporate Website CMS (Workflow, Optimistic Concurrency, Revisions, Rollback)
 * - Phase 29: Financial Command Center (Expenses, Quotations, Summary, Safe CSV Export)
 * - Phase 33: Staff/HR Directory, Infrastructure Health Matrix, Security Center
 * - Phase 34: Versioned Database-Backed Global System Settings
 */

import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { AdminAuthService, AuthenticatedAdminRequest, ROLE_PERMISSIONS } from '../auth';
import { AdminRole, DatabaseRepository } from '../db/types';
import { PortalRepository } from '../portal/types';
import { TransactionalEmailService } from '../services/emailService';
import { GoogleCalendarService } from '../services/calendarService';
import { AdminIdentityService } from '../services/adminIdentityService';
import { CatalogPimService } from '../services/catalogPimService';
import { CmsService, CmsVersionConflictError, CmsWorkflowStatus } from '../services/cmsService';
import { CommunicationsInboxService, mapOutboxToTruthfulDeliveryState } from '../services/communicationsService';
import { EnterpriseOpsService, toCsvCell } from '../services/enterpriseOpsService';
import { sanitizePlainText } from '../validation';

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export interface EnterpriseAdminRouterDeps {
  authService: AdminAuthService;
  db: DatabaseRepository;
  portalRepo: PortalRepository;
  emailService: TransactionalEmailService;
  calendarService: GoogleCalendarService;
  adminIdentityService: AdminIdentityService;
  catalogPimService: CatalogPimService;
  cmsService: CmsService;
  communicationsService: CommunicationsInboxService;
  enterpriseOpsService: EnterpriseOpsService;
  geminiConfigured: boolean;
  dbProviderLabel: string;
}

const VALID_ADMIN_ROLES: AdminRole[] = [
  'super_admin',
  'admin',
  'operations_manager',
  'finance_officer',
  'sales_officer',
  'project_manager',
  'developer',
  'support_officer',
  'auditor',
];

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function createEnterpriseAdminRouter(deps: EnterpriseAdminRouterDeps): Router {
  const router = Router();
  const isDevHelperEnabled = process.env.NODE_ENV !== 'production';

  async function audit(
    req: AuthenticatedAdminRequest,
    action: string,
    entityType: string,
    entityId?: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await deps.db.writeAuditLog({
      correlationId: (req as any).correlationId,
      actor: req.adminUser?.email || 'unknown_admin',
      actorRole: req.adminUser?.role || 'unknown',
      action,
      entityType,
      entityId,
      details,
    });
  }

  // =========================================================================
  // PHASE 23.0 — ADMIN IDENTITY, INVITATIONS, PASSWORD RECOVERY & SESSIONS
  // =========================================================================

  router.get('/auth/me', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const admin = req.adminUser!;
    const permissions = Array.from(ROLE_PERMISSIONS[admin.role] || []);
    const [sessions, notifications, bootstrapDisabled] = await Promise.all([
      deps.adminIdentityService.listActiveSessions(admin.id),
      deps.communicationsService.listNotifications({ unreadOnly: true, limit: 20 }),
      deps.adminIdentityService.isBootstrapDisabled(),
    ]);
    res.json({
      success: true,
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        role: admin.role,
        mfaEnabled: Boolean(admin.mfaEnabled),
        permissions,
      },
      activeSessionCount: sessions.length,
      unreadNotificationCount: notifications.length,
      bootstrapDisabled,
    });
  }));

  router.post('/auth/forgot-password', asyncRoute(async (req: Request, res: Response) => {
    const email = sanitizePlainText(req.body?.email, 254).toLowerCase();
    if (!isValidEmail(email)) {
      res.status(400).json({ success: false, error: 'Enter a valid email address.' });
      return;
    }
    const created = await deps.adminIdentityService.createPasswordReset(email, req.ip || 'unknown');
    if (created) {
      await deps.emailService
        .enqueueAndSendAdminPasswordResetEmail({
          recipientEmail: created.email,
          resetToken: created.rawToken,
        })
        .catch(() => undefined);
    }
    // Always return neutral response to prevent admin email enumeration
    res.status(200).json({
      success: true,
      message: 'If an active administrator account matches that email, password recovery instructions have been queued.',
      ...(isDevHelperEnabled && created ? { devResetToken: created.rawToken } : {}),
    });
  }));

  router.post('/auth/reset-password', asyncRoute(async (req: Request, res: Response) => {
    const token = sanitizePlainText(req.body?.token, 200);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!token || newPassword.length < 12 || newPassword.length > 128) {
      res.status(400).json({
        success: false,
        error: 'Valid recovery token and new password (12–128 characters) are required.',
      });
      return;
    }
    const done = await deps.adminIdentityService.completePasswordReset(token, newPassword);
    if (!done) {
      res.status(400).json({ success: false, error: 'Recovery token is invalid or expired.' });
      return;
    }
    await deps.db
      .writeAuditLog({
        actor: done.email,
        actorRole: 'admin',
        action: 'admin_password_reset_completed',
        entityType: 'admin_identity_credentials',
        entityId: done.adminId,
        details: { sessionsRevoked: true },
      })
      .catch(() => undefined);
    res.status(200).json({
      success: true,
      message: 'Administrator password updated and all previous sessions revoked. Please sign in again.',
    });
  }));

  router.post('/auth/accept-invite', asyncRoute(async (req: Request, res: Response) => {
    const token = sanitizePlainText(req.body?.token, 200);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!token || password.length < 12 || password.length > 128) {
      res.status(400).json({
        success: false,
        error: 'Valid invitation token and password (12–128 characters) are required.',
      });
      return;
    }
    const account = await deps.adminIdentityService.acceptInvitation(token, password);
    if (!account) {
      res.status(400).json({ success: false, error: 'Invitation token is invalid, already used, or expired.' });
      return;
    }
    await deps.db
      .writeAuditLog({
        actor: account.email,
        actorRole: account.role,
        action: 'admin_invitation_accepted',
        entityType: 'admin_users',
        entityId: account.id,
        details: { role: account.role },
      })
      .catch(() => undefined);
    res.status(201).json({ success: true, account });
  }));

  router.post('/auth/change-password', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword || newPassword.length < 12 || newPassword.length > 128) {
      res.status(400).json({
        success: false,
        error: 'Current password and new password (12–128 characters) are required.',
      });
      return;
    }
    const changed = await deps.adminIdentityService.changePassword(
      req.adminUser!.email,
      currentPassword,
      newPassword
    );
    if (!changed) {
      res.status(401).json({ success: false, error: 'Current password is incorrect or account is bootstrap-only.' });
      return;
    }
    await audit(req, 'admin_password_changed', 'admin_identity_credentials', req.adminUser!.id);
    res.json({ success: true, message: 'Password changed successfully.' });
  }));

  router.get('/auth/sessions', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const scopeAll = req.query.scope === 'all' && ROLE_PERMISSIONS[req.adminUser!.role]?.has('security.read');
    const sessions = await deps.adminIdentityService.listActiveSessions(scopeAll ? undefined : req.adminUser!.id);
    res.json({ success: true, total: sessions.length, sessions });
  }));

  router.delete('/auth/sessions/:jti', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const jti = sanitizePlainText(req.params.jti, 120);
    const sessions = await deps.adminIdentityService.listActiveSessions();
    const target = sessions.find((s) => s.jti === jti);
    const canManageAny = ROLE_PERMISSIONS[req.adminUser!.role]?.has('security.read');
    if (target && target.adminId !== req.adminUser!.id && !canManageAny) {
      res.status(403).json({ success: false, error: 'Forbidden: cannot revoke another administrator session.' });
      return;
    }
    const revoked = await deps.adminIdentityService.revokeSession(jti, req.adminUser!.email, 'admin_revoked');
    await audit(req, 'admin_session_revoked', 'admin_sessions', jti, { targetAdminId: target?.adminId });
    res.json({ success: true, revoked });
  }));

  router.post('/auth/sessions/revoke-all', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const requestedAdminId = sanitizePlainText(req.body?.adminId, 120) || req.adminUser!.id;
    const canManageAny = ROLE_PERMISSIONS[req.adminUser!.role]?.has('staff.manage');
    if (requestedAdminId !== req.adminUser!.id && !canManageAny) {
      res.status(403).json({ success: false, error: 'Forbidden: requires staff.manage to revoke another admin.' });
      return;
    }
    const count = await deps.adminIdentityService.revokeAllAdminSessions(
      requestedAdminId,
      req.adminUser!.email,
      'admin_revoke_all'
    );
    await audit(req, 'admin_sessions_revoked_all', 'admin_sessions', requestedAdminId, { revokedCount: count });
    res.json({ success: true, revokedCount: count });
  }));

  router.get('/identity/accounts', deps.authService.requirePermission('staff.manage'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const [accounts, invitations, bootstrapDisabled] = await Promise.all([
      deps.adminIdentityService.listAdminAccounts(),
      deps.adminIdentityService.listInvitations(),
      deps.adminIdentityService.isBootstrapDisabled(),
    ]);
    res.json({ success: true, accounts, invitations, bootstrapDisabled });
  }));

  router.post('/identity/accounts', deps.authService.requirePermission('staff.manage'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const email = sanitizePlainText(req.body?.email, 254).toLowerCase();
    const fullName = sanitizePlainText(req.body?.fullName, 140);
    const role = sanitizePlainText(req.body?.role, 40) as AdminRole;
    // Exact password semantics: do not trim password
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !fullName || !VALID_ADMIN_ROLES.includes(role) || password.length < 12) {
      res.status(400).json({
        success: false,
        error: 'Valid email, fullName, role, and password (12+ chars) are required.',
      });
      return;
    }
    const account = await deps.adminIdentityService.createOrProvisionAdminAccount({
      email,
      fullName,
      role,
      password,
      requirePasswordChange: Boolean(req.body?.requirePasswordChange),
    });
    await audit(req, 'admin_account_provisioned', 'admin_users', account.id, { email: account.email, role: account.role });
    res.status(201).json({ success: true, account });
  }));

  router.patch('/identity/accounts/:adminId', deps.authService.requirePermission('staff.manage'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const adminId = sanitizePlainText(req.params.adminId, 80);
    const role = req.body?.role ? (sanitizePlainText(req.body.role, 40) as AdminRole) : undefined;
    if (role && !VALID_ADMIN_ROLES.includes(role)) {
      res.status(400).json({ success: false, error: 'Invalid admin role.' });
      return;
    }
    const updated = await deps.adminIdentityService.updateAdminAccountRoleOrStatus(adminId, {
      role,
      isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
      unlock: Boolean(req.body?.unlock),
    });
    if (!updated) {
      res.status(404).json({ success: false, error: 'Administrator account not found.' });
      return;
    }
    await audit(req, 'admin_account_updated', 'admin_users', adminId, {
      role: updated.role,
      isActive: updated.isActive,
      unlocked: Boolean(req.body?.unlock),
    });
    res.json({ success: true, account: updated });
  }));

  router.post('/identity/invitations', deps.authService.requirePermission('staff.manage'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const email = sanitizePlainText(req.body?.email, 254).toLowerCase();
    const fullName = sanitizePlainText(req.body?.fullName, 140);
    const role = sanitizePlainText(req.body?.role, 40) as AdminRole;
    const department = sanitizePlainText(req.body?.department || 'Operations', 100);
    if (!isValidEmail(email) || !fullName || !VALID_ADMIN_ROLES.includes(role)) {
      res.status(400).json({ success: false, error: 'Valid email, fullName, and role are required.' });
      return;
    }
    const { invitation, rawToken } = await deps.adminIdentityService.createInvitation({
      email,
      fullName,
      role,
      department,
      invitedBy: req.adminUser!.email,
    });
    const emailStatus = await deps.emailService
      .enqueueAndSendAdminInvitationEmail({
        invitationId: invitation.id,
        recipientEmail: invitation.email,
        fullName: invitation.fullName,
        role: invitation.role,
        invitedBy: req.adminUser!.email,
        inviteToken: rawToken,
      })
      .catch(() => 'failed' as const);
    await audit(req, 'admin_invitation_created', 'admin_invitations', invitation.id, {
      email: invitation.email,
      role: invitation.role,
      deliveryState: mapOutboxToTruthfulDeliveryState(emailStatus),
    });
    res.status(201).json({
      success: true,
      invitation,
      emailDeliveryState: mapOutboxToTruthfulDeliveryState(emailStatus),
      ...(isDevHelperEnabled ? { devInviteToken: rawToken } : {}),
    });
  }));

  router.post('/identity/bootstrap-deactivate', deps.authService.requirePermission('staff.manage'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    if (req.adminUser!.role !== 'super_admin') {
      res.status(403).json({ success: false, error: 'Only super_admin may change bootstrap authentication policy.' });
      return;
    }
    const disabled = req.body?.disabled !== false;
    try {
      const result = await deps.adminIdentityService.setBootstrapDisabled(disabled, req.adminUser!.email);
      await audit(req, disabled ? 'admin_bootstrap_disabled' : 'admin_bootstrap_enabled', 'system_configuration', 'auth.bootstrap_login_disabled', result);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Cannot update bootstrap policy.' });
    }
  }));

  // =========================================================================
  // PHASE 24.0 — DATABASE-DRIVEN PRODUCT, SERVICE & PRICING PIM
  // =========================================================================

  router.get('/products', deps.authService.requirePermission('products.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const products = await deps.catalogPimService.listAdminProducts({
      includeArchived: req.query.includeArchived === 'true',
      categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
      itemType: typeof req.query.itemType === 'string' ? req.query.itemType : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    res.json({ success: true, total: products.length, products });
  }));

  router.get('/products/:id', deps.authService.requirePermission('products.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const product = await deps.catalogPimService.getProductById(sanitizePlainText(req.params.id, 100));
    if (!product) {
      res.status(404).json({ success: false, error: 'Product or service not found.' });
      return;
    }
    const history = await deps.catalogPimService.listPriceHistory(product.id, 30);
    res.json({ success: true, product, history });
  }));

  router.post('/products', deps.authService.requirePermission('products.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const title = sanitizePlainText(req.body?.title, 180);
    const categoryId = sanitizePlainText(req.body?.categoryId || 'corporate-commercial', 80);
    if (!title) {
      res.status(400).json({ success: false, error: 'Product or service title is required.' });
      return;
    }
    const product = await deps.catalogPimService.createProduct(
      {
        title,
        categoryId,
        itemType: req.body?.itemType,
        sku: req.body?.sku ? sanitizePlainText(req.body.sku, 40) : undefined,
        shortDescription: sanitizePlainText(req.body?.shortDescription || '', 500),
        fullDescription: sanitizePlainText(req.body?.fullDescription || '', 3000),
        capabilities: Array.isArray(req.body?.capabilities) ? req.body.capabilities.map((s: unknown) => sanitizePlainText(String(s), 120)) : [],
        deliverables: Array.isArray(req.body?.deliverables) ? req.body.deliverables.map((s: unknown) => sanitizePlainText(String(s), 120)) : [],
        currency: req.body?.currency === 'PHP' ? 'PHP' : 'USD',
        basePriceMinor: typeof req.body?.basePriceMinor === 'number' ? req.body.basePriceMinor : null,
        promoPriceMinor: typeof req.body?.promoPriceMinor === 'number' ? req.body.promoPriceMinor : null,
        monthlyPriceMinor: typeof req.body?.monthlyPriceMinor === 'number' ? req.body.monthlyPriceMinor : null,
        pricingModel: req.body?.pricingModel || 'fixed',
        taxMode: req.body?.taxMode || 'exclusive',
        isPublished: Boolean(req.body?.isPublished),
        publicPriceVisible: req.body?.publicPriceVisible !== false,
        clientOnlyPricing: Boolean(req.body?.clientOnlyPricing),
        requestQuoteMode: Boolean(req.body?.requestQuoteMode),
        directPurchaseEnabled: req.body?.directPurchaseEnabled !== false,
        requiresRegistration: Boolean(req.body?.requiresRegistration),
        requiresSubscription: Boolean(req.body?.requiresSubscription),
        availabilityStatus: req.body?.availabilityStatus || 'available',
        featured: Boolean(req.body?.featured),
      },
      req.adminUser!.email
    );
    await audit(req, 'catalog_product_created', 'catalog_products', product.id, {
      title: product.title,
      basePriceMinor: product.basePriceMinor,
      isPublished: product.isPublished,
    });
    res.status(201).json({ success: true, product });
  }));

  router.patch('/products/:id', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const perms = ROLE_PERMISSIONS[req.adminUser!.role];
    const hasPriceEdit =
      req.body?.basePriceMinor !== undefined ||
      req.body?.promoPriceMinor !== undefined ||
      req.body?.monthlyPriceMinor !== undefined ||
      req.body?.publicPriceVisible !== undefined;
    if (!perms?.has('products.write') && !(hasPriceEdit && perms?.has('pricing.update'))) {
      res.status(403).json({ success: false, error: 'Forbidden: requires products.write or pricing.update permission.' });
      return;
    }
    const id = sanitizePlainText(req.params.id, 100);
    const updated = await deps.catalogPimService.updateProduct(
      id,
      {
        ...(req.body?.title !== undefined ? { title: sanitizePlainText(req.body.title, 180) } : {}),
        ...(req.body?.shortDescription !== undefined ? { shortDescription: sanitizePlainText(req.body.shortDescription, 500) } : {}),
        ...(req.body?.fullDescription !== undefined ? { fullDescription: sanitizePlainText(req.body.fullDescription, 3000) } : {}),
        ...(req.body?.basePriceMinor !== undefined ? { basePriceMinor: req.body.basePriceMinor === null ? null : Math.round(Number(req.body.basePriceMinor)) } : {}),
        ...(req.body?.promoPriceMinor !== undefined ? { promoPriceMinor: req.body.promoPriceMinor === null ? null : Math.round(Number(req.body.promoPriceMinor)) } : {}),
        ...(req.body?.monthlyPriceMinor !== undefined ? { monthlyPriceMinor: req.body.monthlyPriceMinor === null ? null : Math.round(Number(req.body.monthlyPriceMinor)) } : {}),
        ...(req.body?.promoStartsAt !== undefined ? { promoStartsAt: req.body.promoStartsAt } : {}),
        ...(req.body?.promoEndsAt !== undefined ? { promoEndsAt: req.body.promoEndsAt } : {}),
        ...(req.body?.currency !== undefined ? { currency: req.body.currency === 'PHP' ? 'PHP' : 'USD' } : {}),
        ...(req.body?.pricingModel !== undefined ? { pricingModel: req.body.pricingModel } : {}),
        ...(req.body?.isPublished !== undefined ? { isPublished: Boolean(req.body.isPublished) } : {}),
        ...(req.body?.publicPriceVisible !== undefined ? { publicPriceVisible: Boolean(req.body.publicPriceVisible) } : {}),
        ...(req.body?.clientOnlyPricing !== undefined ? { clientOnlyPricing: Boolean(req.body.clientOnlyPricing) } : {}),
        ...(req.body?.requestQuoteMode !== undefined ? { requestQuoteMode: Boolean(req.body.requestQuoteMode) } : {}),
        ...(req.body?.directPurchaseEnabled !== undefined ? { directPurchaseEnabled: Boolean(req.body.directPurchaseEnabled) } : {}),
        ...(req.body?.availabilityStatus !== undefined ? { availabilityStatus: req.body.availabilityStatus } : {}),
        ...(req.body?.featured !== undefined ? { featured: Boolean(req.body.featured) } : {}),
        changeReason: sanitizePlainText(req.body?.changeReason || 'Admin catalog update', 240),
      },
      req.adminUser!.email
    );
    if (!updated) {
      res.status(404).json({ success: false, error: 'Product not found.' });
      return;
    }
    await audit(req, 'catalog_product_updated', 'catalog_products', updated.id, {
      version: updated.version,
      basePriceMinor: updated.basePriceMinor,
      publicPriceVisible: updated.publicPriceVisible,
      isPublished: updated.isPublished,
    });
    res.json({ success: true, product: updated });
  }));

  router.post('/products/:id/duplicate', deps.authService.requirePermission('products.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const dup = await deps.catalogPimService.duplicateProduct(sanitizePlainText(req.params.id, 100), req.adminUser!.email);
    if (!dup) {
      res.status(404).json({ success: false, error: 'Product not found.' });
      return;
    }
    await audit(req, 'catalog_product_duplicated', 'catalog_products', dup.id, { sourceId: req.params.id });
    res.status(201).json({ success: true, product: dup });
  }));

  router.post('/products/:id/archive', deps.authService.requirePermission('products.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const archive = req.body?.archive !== false;
    const updated = await deps.catalogPimService.archiveProduct(
      sanitizePlainText(req.params.id, 100),
      archive,
      req.adminUser!.email
    );
    if (!updated) {
      res.status(404).json({ success: false, error: 'Product not found.' });
      return;
    }
    await audit(req, archive ? 'catalog_product_archived' : 'catalog_product_restored', 'catalog_products', updated.id);
    res.json({ success: true, product: updated });
  }));

  router.post('/products/:id/rollback', deps.authService.requirePermission('pricing.update'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const targetVersion = Number(req.body?.targetVersion);
    if (!Number.isInteger(targetVersion) || targetVersion < 1) {
      res.status(400).json({ success: false, error: 'Positive integer targetVersion is required.' });
      return;
    }
    const rolled = await deps.catalogPimService.rollbackToVersion(
      sanitizePlainText(req.params.id, 100),
      targetVersion,
      req.adminUser!.email,
      sanitizePlainText(req.body?.reason || '', 240)
    );
    if (!rolled) {
      res.status(404).json({ success: false, error: 'Product or target version snapshot not found.' });
      return;
    }
    await audit(req, 'catalog_product_rolled_back', 'catalog_products', rolled.id, { targetVersion, newVersion: rolled.version });
    res.json({ success: true, product: rolled });
  }));

  router.get('/pricing/history', deps.authService.requirePermission('products.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const productId = typeof req.query.productId === 'string' ? req.query.productId : undefined;
    const history = await deps.catalogPimService.listPriceHistory(productId, 100);
    res.json({ success: true, total: history.length, history });
  }));

  // =========================================================================
  // PHASE 25.0 — CLIENT LIFECYCLE & SESSION ACCESS ENFORCEMENT
  // =========================================================================

  router.post('/clients/:userId/suspend', deps.authService.requirePermission('customers.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const userId = sanitizePlainText(req.params.userId, 80);
    const reason = sanitizePlainText(req.body?.reason || 'Suspended by administrator', 400);
    const updated = deps.portalRepo.suspendUser
      ? await deps.portalRepo.suspendUser(userId, reason, req.adminUser!.email)
      : null;
    if (!updated) {
      res.status(404).json({ success: false, error: 'Client account not found.' });
      return;
    }
    await deps.portalRepo.revokeAllUserSessions(userId);
    const emailStatus = await deps.emailService
      .enqueueAndSendClientAccountStatusEmail({ userId, recipientEmail: updated.email, status: 'suspended', reason })
      .catch(() => 'failed' as const);
    await audit(req, 'client_account_suspended', 'client_users', userId, { reason, sessionsRevoked: true });
    res.json({
      success: true,
      customer: updated,
      lifecycleState: 'SUSPENDED',
      sessionsRevoked: true,
      emailDeliveryState: mapOutboxToTruthfulDeliveryState(emailStatus),
    });
  }));

  router.post('/clients/:userId/reinstate', deps.authService.requirePermission('customers.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const userId = sanitizePlainText(req.params.userId, 80);
    const reason = sanitizePlainText(req.body?.reason || 'Reinstated by administrator', 400);
    const updated = deps.portalRepo.reactivateUser
      ? await deps.portalRepo.reactivateUser(userId, req.adminUser!.email)
      : null;
    if (!updated) {
      res.status(404).json({ success: false, error: 'Client account not found.' });
      return;
    }
    const emailStatus = await deps.emailService
      .enqueueAndSendClientAccountStatusEmail({ userId, recipientEmail: updated.email, status: 'reinstated', reason })
      .catch(() => 'failed' as const);
    await audit(req, 'client_account_reinstated', 'client_users', userId, { reason });
    res.json({
      success: true,
      customer: updated,
      lifecycleState: 'ACTIVE',
      emailDeliveryState: mapOutboxToTruthfulDeliveryState(emailStatus),
    });
  }));

  router.post('/clients/:userId/terminate', deps.authService.requirePermission('customers.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const userId = sanitizePlainText(req.params.userId, 80);
    const reason = sanitizePlainText(req.body?.reason || 'Terminated by administrator', 400);
    const user = await deps.portalRepo.findUserById(userId);
    if (!user) {
      res.status(404).json({ success: false, error: 'Client account not found.' });
      return;
    }
    if (deps.portalRepo.suspendUser) {
      await deps.portalRepo.suspendUser(userId, `TERMINATED: ${reason}`, req.adminUser!.email);
    }
    await deps.portalRepo.requestAccountClosure(userId, reason);
    await deps.portalRepo.revokeAllUserSessions(userId);
    const updated = await deps.portalRepo.findUserById(userId);
    const emailStatus = await deps.emailService
      .enqueueAndSendClientAccountStatusEmail({ userId, recipientEmail: user.email, status: 'terminated', reason })
      .catch(() => 'failed' as const);
    await audit(req, 'client_account_terminated', 'client_users', userId, { reason, sessionsRevoked: true });
    res.json({
      success: true,
      customer: updated || user,
      lifecycleState: 'TERMINATED',
      sessionsRevoked: true,
      emailDeliveryState: mapOutboxToTruthfulDeliveryState(emailStatus),
    });
  }));

  router.post('/clients/:userId/revoke-sessions', deps.authService.requirePermission('customers.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const userId = sanitizePlainText(req.params.userId, 80);
    const user = await deps.portalRepo.findUserById(userId);
    if (!user) {
      res.status(404).json({ success: false, error: 'Client account not found.' });
      return;
    }
    await deps.portalRepo.revokeAllUserSessions(userId);
    await audit(req, 'client_sessions_revoked', 'client_sessions', userId);
    res.json({ success: true, userId, sessionsRevoked: true });
  }));

  router.post('/clients/:userId/resend-verification', deps.authService.requirePermission('customers.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const userId = sanitizePlainText(req.params.userId, 80);
    const user = await deps.portalRepo.findUserById(userId);
    if (!user) {
      res.status(404).json({ success: false, error: 'Client account not found.' });
      return;
    }
    if (user.emailVerified) {
      res.json({ success: true, alreadyVerified: true, message: 'Client email is already verified.' });
      return;
    }
    const rawToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await deps.portalRepo.setVerificationToken(user.id, sha256Hex(rawToken), expiresAt);
    const profile = await deps.portalRepo.getProfile(user.id).catch(() => null);
    const emailStatus = await deps.emailService
      .enqueueAndSendRegistrationVerificationEmail({
        userId: user.id,
        email: user.email,
        fullName: profile ? `${profile.firstName} ${profile.lastName}`.trim() : user.email,
        verificationToken: rawToken,
      })
      .catch(() => 'failed' as const);
    const deliveryState = mapOutboxToTruthfulDeliveryState(emailStatus);
    // Never log plaintext token in audit logs
    await audit(req, 'client_verification_resent', 'client_users', userId, { deliveryState, expiresAt });
    res.json({
      success: true,
      userId,
      emailDeliveryState: deliveryState,
      ...(isDevHelperEnabled ? { devVerificationToken: rawToken } : {}),
    });
  }));

  // =========================================================================
  // PHASE 26.0 — CORPORATE INBOX & DURABLE ADMIN NOTIFICATIONS
  // =========================================================================

  router.get('/communications/inbox', deps.authService.requirePermission('support.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const threads = await deps.communicationsService.listThreads(status);
    res.json({ success: true, total: threads.length, threads });
  }));

  router.get('/communications/inbox/:threadId', deps.authService.requirePermission('support.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const result = await deps.communicationsService.getThreadWithMessages(sanitizePlainText(req.params.threadId, 80));
    if (!result) {
      res.status(404).json({ success: false, error: 'Inbox thread not found.' });
      return;
    }
    res.json({ success: true, ...result });
  }));

  router.patch('/communications/inbox/:threadId', deps.authService.requirePermission('communications.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const threadId = sanitizePlainText(req.params.threadId, 80);
    const updated = await deps.communicationsService.updateThread(threadId, {
      status: req.body?.status,
      priority: req.body?.priority,
      assignedTo: req.body?.assignedTo,
      linkedClientId: req.body?.linkedClientId,
      linkedLeadId: req.body?.linkedLeadId,
      addInternalNote:
        typeof req.body?.internalNote === 'string' && req.body.internalNote.trim()
          ? { author: req.adminUser!.email, body: req.body.internalNote }
          : undefined,
    });
    if (!updated) {
      res.status(404).json({ success: false, error: 'Inbox thread not found.' });
      return;
    }
    await audit(req, 'corporate_inbox_thread_updated', 'corporate_inbox_threads', threadId, {
      status: updated.status,
      assignedTo: updated.assignedTo,
    });
    res.json({ success: true, thread: updated });
  }));

  router.post('/communications/inbox/:threadId/reply', deps.authService.requirePermission('communications.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const threadId = sanitizePlainText(req.params.threadId, 80);
    const bodyText = sanitizePlainText(req.body?.bodyText, 8000);
    if (!bodyText) {
      res.status(400).json({ success: false, error: 'Reply bodyText is required.' });
      return;
    }
    const found = await deps.communicationsService.getThreadWithMessages(threadId);
    if (!found) {
      res.status(404).json({ success: false, error: 'Inbox thread not found.' });
      return;
    }
    const emailStatus = await deps.emailService
      .enqueueAndSendCorporateReplyEmail({
        threadCode: found.thread.threadCode,
        recipientEmail: found.thread.fromEmail,
        subject: found.thread.subject,
        bodyText,
      })
      .catch(() => 'failed' as const);
    const truthfulState = mapOutboxToTruthfulDeliveryState(emailStatus);
    const message = await deps.communicationsService.recordOutboundReply({
      threadId: found.thread.id,
      senderEmail: (process.env.EMAIL_FROM || 'contact@ophireummultimedia.com').trim(),
      recipientEmail: found.thread.fromEmail,
      subject: found.thread.subject.startsWith('Re:') ? found.thread.subject : `Re: ${found.thread.subject}`,
      textBody: bodyText,
      deliveryStatus: truthfulState,
      actorEmail: req.adminUser!.email,
    });
    await audit(req, 'corporate_inbox_reply_dispatched', 'corporate_inbox_messages', message.id, {
      threadCode: found.thread.threadCode,
      deliveryStatus: truthfulState,
    });
    res.status(201).json({ success: true, message, deliveryStatus: truthfulState });
  }));

  router.get('/notifications', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const unreadOnly = req.query.unreadOnly === 'true';
    const notifications = await deps.communicationsService.listNotifications({ unreadOnly, limit: 60 });
    res.json({ success: true, total: notifications.length, notifications });
  }));

  router.patch('/notifications/:id/read', deps.authService.requireAdmin, asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const ok = await deps.communicationsService.markNotificationRead(sanitizePlainText(req.params.id, 80));
    res.json({ success: true, updated: ok });
  }));

  // =========================================================================
  // PHASE 27.0 — CORPORATE WEBSITE CMS
  // =========================================================================

  router.get('/website/content', deps.authService.requirePermission('dashboard.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const status = typeof req.query.status === 'string' ? (req.query.status as CmsWorkflowStatus) : undefined;
    const entries = await deps.cmsService.listEntries({ status });
    res.json({ success: true, total: entries.length, entries });
  }));

  router.post('/website/content', deps.authService.requirePermission('website.content.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const slug = sanitizePlainText(req.body?.slug, 100);
    const sectionKey = sanitizePlainText(req.body?.sectionKey || 'custom', 64);
    const title = sanitizePlainText(req.body?.title, 200);
    if (!slug || !title) {
      res.status(400).json({ success: false, error: 'slug and title are required.' });
      return;
    }
    const entry = await deps.cmsService.createEntry(
      {
        slug,
        sectionKey,
        title,
        contentType: req.body?.contentType,
        status: req.body?.status,
        payload: req.body?.payload,
        seoTitle: req.body?.seoTitle,
        seoDescription: req.body?.seoDescription,
        canonicalUrl: req.body?.canonicalUrl,
        scheduledFor: req.body?.scheduledFor,
      },
      req.adminUser!.email
    );
    await audit(req, 'cms_content_created', 'cms_content_entries', entry.id, { slug: entry.slug, status: entry.status });
    res.status(201).json({ success: true, entry });
  }));

  router.patch('/website/content/:id', deps.authService.requirePermission('website.content.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const id = sanitizePlainText(req.params.id, 80);
    try {
      const updated = await deps.cmsService.updateEntry(
        id,
        {
          title: req.body?.title,
          status: req.body?.status,
          payload: req.body?.payload,
          seoTitle: req.body?.seoTitle,
          seoDescription: req.body?.seoDescription,
          canonicalUrl: req.body?.canonicalUrl,
          scheduledFor: req.body?.scheduledFor,
          expectedVersion: typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
          changeNote: req.body?.changeNote,
        },
        req.adminUser!.email
      );
      if (!updated) {
        res.status(404).json({ success: false, error: 'CMS entry not found.' });
        return;
      }
      await audit(req, 'cms_content_updated', 'cms_content_entries', updated.id, {
        slug: updated.slug,
        status: updated.status,
        version: updated.version,
      });
      res.json({ success: true, entry: updated });
    } catch (err: any) {
      if (err instanceof CmsVersionConflictError) {
        res.status(409).json({ success: false, code: err.code, error: err.message });
        return;
      }
      res.status(400).json({ success: false, error: err?.message || 'CMS update failed.' });
    }
  }));

  router.get('/website/content/:id/revisions', deps.authService.requirePermission('dashboard.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const revisions = await deps.cmsService.listRevisions(sanitizePlainText(req.params.id, 80));
    res.json({ success: true, total: revisions.length, revisions });
  }));

  router.post('/website/content/:id/rollback', deps.authService.requirePermission('website.content.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const targetVersion = Number(req.body?.targetVersion);
    if (!Number.isInteger(targetVersion) || targetVersion < 1) {
      res.status(400).json({ success: false, error: 'Positive integer targetVersion is required.' });
      return;
    }
    const rolled = await deps.cmsService.rollbackEntry(
      sanitizePlainText(req.params.id, 80),
      targetVersion,
      req.adminUser!.email
    );
    if (!rolled) {
      res.status(404).json({ success: false, error: 'CMS entry or target revision not found.' });
      return;
    }
    await audit(req, 'cms_content_rolled_back', 'cms_content_entries', rolled.id, { targetVersion, newVersion: rolled.version });
    res.json({ success: true, entry: rolled });
  }));

  // =========================================================================
  // PHASE 29.0 — FINANCIAL COMMAND CENTER (EXPENSES, QUOTATIONS, CSV)
  // =========================================================================

  router.get('/finance/summary', deps.authService.requirePermission('payments.read'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const [orders, payments, invoices, refunds, expenses, quotations] = await Promise.all([
      deps.portalRepo.adminListOrders ? deps.portalRepo.adminListOrders() : Promise.resolve([]),
      deps.portalRepo.adminListPayments ? deps.portalRepo.adminListPayments() : Promise.resolve([]),
      deps.portalRepo.adminListInvoices ? deps.portalRepo.adminListInvoices() : Promise.resolve([]),
      deps.portalRepo.adminListRefunds ? deps.portalRepo.adminListRefunds() : Promise.resolve([]),
      deps.enterpriseOpsService.listExpenses(),
      deps.enterpriseOpsService.listQuotations(),
    ]);

    const paidRevenueUsdMinor = payments
      .filter((p) => p.status === 'paid' && p.currency === 'USD')
      .reduce((sum, p) => sum + p.amountMinor, 0);
    const totalExpensesUsdMinor = expenses
      .filter((e) => e.currency === 'USD' && e.approvalStatus !== 'rejected')
      .reduce((sum, e) => sum + e.amountMinor, 0);
    const refundedUsdMinor = refunds
      .filter((r) => (r.status === 'approved' || r.status === 'processed') && r.currency === 'USD')
      .reduce((sum, r) => sum + r.amountMinor, 0);
    const openQuotesUsdMinor = quotations
      .filter((q) => (q.status === 'draft' || q.status === 'sent') && q.currency === 'USD')
      .reduce((sum, q) => sum + q.totalMinor, 0);

    res.json({
      success: true,
      livePaymentsEnabled: false,
      summary: {
        paidRevenueUsdMinor,
        totalExpensesUsdMinor,
        refundedUsdMinor,
        netPositionUsdMinor: paidRevenueUsdMinor - refundedUsdMinor - totalExpensesUsdMinor,
        openQuotesUsdMinor,
        totalOrders: orders.length,
        totalInvoices: invoices.length,
        totalExpenses: expenses.length,
        totalQuotations: quotations.length,
      },
      expenses,
      quotations,
    });
  }));

  router.post('/finance/expenses', deps.authService.requirePermission('invoices.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    try {
      const expense = await deps.enterpriseOpsService.createExpense(
        {
          category: sanitizePlainText(req.body?.category || 'Operations', 80),
          vendorName: sanitizePlainText(req.body?.vendorName || '', 140),
          description: sanitizePlainText(req.body?.description || '', 500),
          currency: req.body?.currency === 'PHP' ? 'PHP' : 'USD',
          amountMinor: Number(req.body?.amountMinor),
          incurredDate: req.body?.incurredDate,
          linkedProjectId: req.body?.linkedProjectId,
          receiptReference: req.body?.receiptReference,
        },
        req.adminUser!.email
      );
      await audit(req, 'finance_expense_recorded', 'financial_expenses', expense.id, {
        expenseReference: expense.expenseReference,
        amountMinor: expense.amountMinor,
        currency: expense.currency,
      });
      res.status(201).json({ success: true, expense });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Invalid expense input.' });
    }
  }));

  router.patch('/finance/expenses/:id', deps.authService.requirePermission('payments.refund'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const status = sanitizePlainText(req.body?.approvalStatus, 30) as 'approved' | 'rejected' | 'reimbursed';
    if (!['approved', 'rejected', 'reimbursed'].includes(status)) {
      res.status(400).json({ success: false, error: 'approvalStatus must be approved, rejected, or reimbursed.' });
      return;
    }
    const updated = await deps.enterpriseOpsService.approveExpense(
      sanitizePlainText(req.params.id, 80),
      status,
      req.adminUser!.email
    );
    if (!updated) {
      res.status(404).json({ success: false, error: 'Expense not found.' });
      return;
    }
    await audit(req, `finance_expense_${status}`, 'financial_expenses', updated.id);
    res.json({ success: true, expense: updated });
  }));

  router.post('/finance/quotations', deps.authService.requirePermission('invoices.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const clientName = sanitizePlainText(req.body?.clientName, 140);
    const clientEmail = sanitizePlainText(req.body?.clientEmail, 254).toLowerCase();
    if (!clientName || !isValidEmail(clientEmail)) {
      res.status(400).json({ success: false, error: 'Valid clientName and clientEmail are required.' });
      return;
    }
    try {
      const quotation = await deps.enterpriseOpsService.createQuotation(
        {
          clientName,
          clientEmail,
          organizationName: req.body?.organizationName,
          linkedClientId: req.body?.linkedClientId,
          linkedLeadId: req.body?.linkedLeadId,
          currency: req.body?.currency === 'PHP' ? 'PHP' : 'USD',
          lineItems: req.body?.lineItems,
          discountMinor: req.body?.discountMinor,
          taxMinor: req.body?.taxMinor,
          notes: req.body?.notes,
          validUntil: req.body?.validUntil,
        },
        req.adminUser!.email
      );
      await audit(req, 'finance_quotation_created', 'financial_quotations', quotation.id, {
        quoteNumber: quotation.quoteNumber,
        totalMinor: quotation.totalMinor,
        currency: quotation.currency,
      });
      res.status(201).json({ success: true, quotation });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Invalid quotation input.' });
    }
  }));

  router.patch('/finance/quotations/:id', deps.authService.requirePermission('invoices.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const status = sanitizePlainText(req.body?.status, 30) as 'draft' | 'sent' | 'accepted' | 'declined' | 'expired' | 'converted';
    if (!['draft', 'sent', 'accepted', 'declined', 'expired', 'converted'].includes(status)) {
      res.status(400).json({ success: false, error: 'Invalid quotation status.' });
      return;
    }
    const updated = await deps.enterpriseOpsService.updateQuotationStatus(
      sanitizePlainText(req.params.id, 80),
      status
    );
    if (!updated) {
      res.status(404).json({ success: false, error: 'Quotation not found.' });
      return;
    }
    await audit(req, 'finance_quotation_status_updated', 'financial_quotations', updated.id, { status });
    res.json({ success: true, quotation: updated });
  }));

  router.get('/finance/export.csv', deps.authService.requirePermission('analytics.export'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const [expenses, quotations] = await Promise.all([
      deps.enterpriseOpsService.listExpenses(),
      deps.enterpriseOpsService.listQuotations(),
    ]);
    const rows: string[] = [
      ['RecordType', 'Reference', 'Party', 'Status', 'Currency', 'AmountMinor', 'Date'].map(toCsvCell).join(','),
      ...expenses.map((e) =>
        ['EXPENSE', e.expenseReference, e.vendorName, e.approvalStatus, e.currency, e.amountMinor, e.incurredDate]
          .map(toCsvCell)
          .join(',')
      ),
      ...quotations.map((q) =>
        ['QUOTATION', q.quoteNumber, q.clientName, q.status, q.currency, q.totalMinor, q.createdAt.slice(0, 10)]
          .map(toCsvCell)
          .join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="ophireum-finance-ledger.csv"');
    res.send(rows.join('\n'));
  }));

  // =========================================================================
  // PHASE 33.0 — STAFF & HR ADMINISTRATION
  // =========================================================================

  router.get('/staff', deps.authService.requirePermission('dashboard.read'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const staff = await deps.enterpriseOpsService.listStaff();
    res.json({ success: true, total: staff.length, staff });
  }));

  router.post('/staff', deps.authService.requirePermission('staff.manage'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const email = sanitizePlainText(req.body?.email, 254).toLowerCase();
    const fullName = sanitizePlainText(req.body?.fullName, 140);
    if (!isValidEmail(email) || !fullName) {
      res.status(400).json({ success: false, error: 'Valid email and fullName are required.' });
      return;
    }
    const profile = await deps.enterpriseOpsService.createStaffProfile(
      {
        email,
        fullName,
        department: req.body?.department || 'Production Operations',
        jobTitle: req.body?.jobTitle || 'Operations Specialist',
        roleCode: req.body?.roleCode || 'production_staff',
        weeklyCapacityHours: req.body?.weeklyCapacityHours,
        skills: req.body?.skills,
      },
      req.adminUser!.email
    );
    await audit(req, 'staff_profile_created', 'staff_profiles', profile.id, { email: profile.email, department: profile.department });
    res.status(201).json({ success: true, staff: profile });
  }));

  router.patch('/staff/:id', deps.authService.requirePermission('staff.manage'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const id = sanitizePlainText(req.params.id, 80);
    const updated = await deps.enterpriseOpsService.updateStaffProfile(
      id,
      {
        department: req.body?.department,
        jobTitle: req.body?.jobTitle,
        roleCode: req.body?.roleCode,
        employmentStatus: req.body?.employmentStatus,
        availabilityStatus: req.body?.availabilityStatus,
        weeklyCapacityHours: req.body?.weeklyCapacityHours,
        assignedWorkloadHours: req.body?.assignedWorkloadHours,
        skills: req.body?.skills,
        offboardingNote: req.body?.offboardingNote,
      },
      req.adminUser!.email
    );
    if (!updated) {
      res.status(404).json({ success: false, error: 'Staff profile not found.' });
      return;
    }
    await audit(req, 'staff_profile_updated', 'staff_profiles', updated.id, {
      employmentStatus: updated.employmentStatus,
      availabilityStatus: updated.availabilityStatus,
    });
    res.json({ success: true, staff: updated });
  }));

  // =========================================================================
  // PHASE 33–34 — INFRASTRUCTURE HEALTH, SECURITY CENTER & VERSIONED SETTINGS
  // =========================================================================

  router.get('/infrastructure/health', deps.authService.requirePermission('infrastructure.read'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const dbPing = await deps.db.ping();
    const emailConfigured = deps.emailService.isConfigured;
    const calendarConfigured = deps.calendarService.isConfigured;
    const services = [
      {
        id: 'api_gateway',
        name: 'OPHIREUM Express API Gateway',
        status: 'HEALTHY',
        detail: `Node ${process.version} · uptime ${Math.floor(process.uptime())}s`,
      },
      {
        id: 'database',
        name: `Primary Database (${deps.dbProviderLabel})`,
        status: dbPing.ok ? 'HEALTHY' : dbPing.configured ? 'UNAVAILABLE' : 'UNCONFIGURED',
        detail: dbPing.ok ? `Connected (${dbPing.latencyMs ?? 0} ms)` : dbPing.error || 'Not configured',
      },
      {
        id: 'ai_provider',
        name: 'Gemini AI Provider',
        status: deps.geminiConfigured ? 'HEALTHY' : 'UNCONFIGURED',
        detail: deps.geminiConfigured ? 'API key configured on backend' : 'GEMINI_API_KEY not configured (honest fallback mode)',
      },
      {
        id: 'transactional_email',
        name: 'Resend Corporate Email Transport',
        status: emailConfigured ? 'HEALTHY' : 'UNCONFIGURED',
        detail: emailConfigured ? `Sender: ${process.env.EMAIL_FROM || 'contact@ophireummultimedia.com'}` : 'RESEND_API_KEY not configured',
      },
      {
        id: 'google_calendar',
        name: 'Google Calendar Consultation Sync',
        status: calendarConfigured ? 'HEALTHY' : 'UNCONFIGURED',
        detail: calendarConfigured ? 'Service account credentials present' : 'Calendar credentials not configured',
      },
      {
        id: 'payments_gateway',
        name: 'Commercial Payment Gateways',
        status: 'UNCONFIGURED',
        detail: 'live_payments_enabled = false (sandbox / manual verification mode enforced)',
      },
    ];
    res.json({
      success: true,
      checkedAt: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'development',
      services,
    });
  }));

  router.get('/security/overview', deps.authService.requirePermission('security.read'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const [activeSessions, accounts, auditRes, bootstrapDisabled] = await Promise.all([
      deps.adminIdentityService.listActiveSessions(),
      deps.adminIdentityService.listAdminAccounts(),
      deps.db.listAuditLogs({ limit: 50, offset: 0 }),
      deps.adminIdentityService.isBootstrapDisabled(),
    ]);
    const failedLogins = deps.adminIdentityService.listRecentFailedAttempts(50);
    const lockedAccounts = accounts.filter((a) => a.lockedUntil && new Date(a.lockedUntil).getTime() > Date.now());
    res.json({
      success: true,
      summary: {
        activeSessionCount: activeSessions.length,
        totalAdminAccounts: accounts.length,
        mfaEnrolledCount: accounts.filter((a) => a.mfaEnabled).length,
        lockedAccountCount: lockedAccounts.length,
        recentFailedLoginsCount: failedLogins.length,
        bootstrapDisabled,
      },
      activeSessions,
      failedLogins,
      lockedAccounts,
      recentAuditLogs: auditRes.records,
    });
  }));

  router.get('/settings', deps.authService.requirePermission('dashboard.read'), asyncRoute(async (_req: AuthenticatedAdminRequest, res: Response) => {
    const settings = await deps.enterpriseOpsService.listSystemConfigs();
    res.json({ success: true, total: settings.length, settings });
  }));

  router.put('/settings/:key', deps.authService.requirePermission('config.write'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const key = sanitizePlainText(req.params.key, 80);
    if (req.body?.value === undefined) {
      res.status(400).json({ success: false, error: 'Configuration value is required.' });
      return;
    }
    try {
      const updated = await deps.enterpriseOpsService.setSystemConfig(
        key,
        req.body.value,
        sanitizePlainText(req.body?.category || 'general', 60),
        sanitizePlainText(req.body?.description || '', 300),
        req.adminUser!.email
      );
      await audit(req, 'system_setting_updated', 'system_configuration_versions', updated.key, {
        version: updated.version,
        category: updated.category,
      });
      res.json({ success: true, setting: updated });
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Configuration update rejected.' });
    }
  }));

  router.get('/settings/:key/history', deps.authService.requirePermission('security.read'), asyncRoute(async (req: AuthenticatedAdminRequest, res: Response) => {
    const history = await deps.enterpriseOpsService.listSystemConfigHistory(sanitizePlainText(req.params.key, 80));
    res.json({ success: true, total: history.length, history });
  }));

  return router;
}
