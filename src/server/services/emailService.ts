import { DatabaseRepository, SolutionRequestRecord, AppointmentRecord, EmailOutboxRecord } from '../db/types';
import { escapeHtml } from '../validation';
import { logStructured } from '../logger';
import crypto from 'crypto';
import { COMPANY_CONFIG } from '../../data/companyConfig';
import { BRAND_ASSETS } from '../../data/brandAssets';

function renderOfficialEmailHeader(subtitle: string): string {
  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-bottom:1px solid #1E293B;padding-bottom:16px;margin-bottom:20px;">
      <tr>
        <td width="56" valign="middle" style="padding-right:12px;">
          <img
            src="${escapeHtml(BRAND_ASSETS.hostedPrimaryLogoUrl)}"
            alt="${escapeHtml(BRAND_ASSETS.altText)}"
            width="48"
            height="48"
            style="display:block;width:48px;height:48px;border-radius:9999px;border:1.5px solid #D4AF37;object-fit:cover;background:#ffffff;"
          />
        </td>
        <td valign="middle">
          <div style="font-size:16px;font-weight:700;letter-spacing:0.04em;color:#FFFFFF;margin:0;">OPHIREUM MULTIMEDIA PRODUCTION</div>
          <div style="font-size:12px;color:#00C2C7;margin-top:2px;">${escapeHtml(subtitle)}</div>
        </td>
      </tr>
    </table>
  `;
}

export interface EmailSendResult {
  status: 'sent' | 'failed' | 'unconfigured';
  providerReference?: string;
  error?: string;
}

export interface EmailTransport {
  readonly isConfigured: boolean;
  send(params: {
    to: string;
    from: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey?: string;
  }): Promise<EmailSendResult>;
}

export class ResendEmailTransport implements EmailTransport {
  private readonly apiKey: string;
  public readonly isConfigured: boolean;

  constructor(apiKey?: string) {
    this.apiKey = (apiKey ?? process.env.RESEND_API_KEY ?? '').trim();
    this.isConfigured = Boolean(this.apiKey && !this.apiKey.includes('your_') && this.apiKey.length >= 10);
  }

  async send(params: {
    to: string;
    from: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey?: string;
  }): Promise<EmailSendResult> {
    if (!this.isConfigured) {
      return {
        status: 'unconfigured',
        error: 'RESEND_API_KEY is not configured on the server.',
      };
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          ...(params.idempotencyKey ? { 'Idempotency-Key': params.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: params.from,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          status: 'failed',
          error: payload?.message || payload?.error || `Resend API error HTTP ${response.status}`,
        };
      }

      return {
        status: 'sent',
        providerReference: typeof payload?.id === 'string' ? payload.id : undefined,
      };
    } catch (err: any) {
      return {
        status: 'failed',
        error: err?.message || 'Network failure calling email provider',
      };
    }
  }
}

export class TransactionalEmailService {
  private readonly fromAddress: string;
  private readonly adminInbox: string;

  constructor(
    private readonly db: DatabaseRepository,
    private readonly transport: EmailTransport = new ResendEmailTransport()
  ) {
    this.fromAddress =
      process.env.EMAIL_FROM || 'Ophireum Multimedia Production <no-reply@ophireummultimedia.com>';
    this.adminInbox =
      process.env.ADMIN_NOTIFICATION_EMAIL || 'ophireum.multimedia@gmail.com';
  }

  public isConfigured(): boolean {
    return this.transport.isConfigured;
  }

  private static readonly MAX_DELIVERY_ATTEMPTS = 5;

  private isAlreadyDispatchedOrDelivered(status: EmailOutboxRecord['status']): boolean {
    return status === 'sent' || status === 'provider_accepted' || status === 'delivered';
  }

  private async dispatchOutboxItem(
    item: EmailOutboxRecord,
    correlationId?: string,
    transientBody?: { htmlBody: string; textBody: string }
  ): Promise<EmailOutboxRecord['status']> {
    // Duplicate-send guard: never re-dispatch messages already accepted by provider or confirmed delivered
    if (this.isAlreadyDispatchedOrDelivered(item.status)) {
      return item.status;
    }

    const attemptNumber = item.deliveryAttempts + 1;
    const result = await this.transport.send({
      to: item.recipientEmail,
      from: this.fromAddress,
      subject: item.subject,
      html: transientBody?.htmlBody ?? item.htmlBody,
      text: transientBody?.textBody ?? item.textBody,
      idempotencyKey: item.dedupeKey,
    });

    if (result.status === 'sent') {
      await this.db.updateOutboxStatus(item.id, {
        status: 'sent',
        providerReference: result.providerReference,
        deliveryAttempts: attemptNumber,
        sentAt: new Date().toISOString(),
        nextRetryAt: null,
      });
      logStructured('info', 'email_dispatched_awaiting_delivery_webhook', {
        correlationId,
        entityType: item.entityType,
        entityReference: item.entityReference,
        notificationType: item.notificationType,
        recipientEmail: item.recipientEmail,
        providerReference: result.providerReference,
      });
      return 'sent';
    }

    if (result.status === 'unconfigured') {
      await this.db.updateOutboxStatus(item.id, {
        status: 'unconfigured',
        deliveryAttempts: attemptNumber,
        lastError: result.error,
        nextRetryAt: null,
      });
      logStructured('warn', 'email_dispatch_skipped_unconfigured', {
        correlationId,
        entityType: item.entityType,
        entityReference: item.entityReference,
        notificationType: item.notificationType,
      });
      return 'unconfigured';
    }

    const isDeadLettered = attemptNumber >= TransactionalEmailService.MAX_DELIVERY_ATTEMPTS;
    const backoffMinutes = Math.min(60, Math.pow(2, attemptNumber));
    const nextRetryAt = isDeadLettered
      ? null
      : new Date(Date.now() + backoffMinutes * 60 * 1000).toISOString();
    await this.db.updateOutboxStatus(item.id, {
      status: 'failed',
      deliveryAttempts: attemptNumber,
      lastError: isDeadLettered
        ? `Dead-lettered after ${attemptNumber} attempts: ${result.error || 'provider error'}`
        : result.error,
      nextRetryAt,
    });
    logStructured('error', isDeadLettered ? 'email_dead_lettered' : 'email_dispatch_failed', {
      correlationId,
      entityType: item.entityType,
      entityReference: item.entityReference,
      notificationType: item.notificationType,
      attemptNumber,
      deadLettered: isDeadLettered,
      error: result.error,
    });
    return 'failed';
  }

  public async enqueueAndSendSolutionRequestEmails(
    requestRecord: SolutionRequestRecord,
    correlationId?: string
  ): Promise<{
    customerStatus: EmailOutboxRecord['status'];
    adminStatus: EmailOutboxRecord['status'];
    overallStatus: 'sent' | 'failed' | 'unconfigured';
  }> {
    const safeName = escapeHtml(requestRecord.fullName);
    const safeOrg = escapeHtml(requestRecord.company);
    const safeEmail = escapeHtml(requestRecord.email);
    const safePhone = escapeHtml(requestRecord.contactNumber);
    const safeNotes = escapeHtml(requestRecord.projectDescription);
    const safeTimeline = escapeHtml(requestRecord.targetTimeline || 'To be confirmed');

    const serviceRowsHtml =
      requestRecord.selectedServices.length > 0
        ? requestRecord.selectedServices
            .map(
              (s) =>
                `<li><strong>${escapeHtml(s.title)}</strong> — Starting at $${Number(
                  s.startingUsd
                ).toLocaleString('en-US')}${
                  s.monthlyUsd ? ` + $${Number(s.monthlyUsd).toLocaleString('en-US')}/mo` : ''
                }</li>`
            )
            .join('')
        : `<li><strong>${escapeHtml(requestRecord.serviceTitle)}</strong></li>`;

    const servicesText =
      requestRecord.selectedServices.length > 0
        ? requestRecord.selectedServices
            .map(
              (s) =>
                `- ${s.title}: Starting at $${Number(s.startingUsd).toLocaleString('en-US')}${
                  s.monthlyUsd ? ` + $${Number(s.monthlyUsd).toLocaleString('en-US')}/mo` : ''
                }`
            )
            .join('\n')
        : `- ${requestRecord.serviceTitle}`;

    // 1. Customer Confirmation Email
    const customerSubject = `Ophireum Solution Request Received [${requestRecord.referenceCode}]`;
    const customerText = [
      `Dear ${requestRecord.fullName},`,
      '',
      `We have received your custom solution request under ${requestRecord.company} with reference ${requestRecord.referenceCode}.`,
      '',
      'Selected Services & Options:',
      servicesText,
      '',
      `Preliminary Starting Estimate: $${requestRecord.estimatedOneTimeStartingUsd.toLocaleString('en-US')} USD${
        requestRecord.estimatedMonthlyStartingUsd > 0
          ? ` + $${requestRecord.estimatedMonthlyStartingUsd.toLocaleString('en-US')}/month`
          : ''
      }`,
      `Target Timeline: ${requestRecord.targetTimeline || 'To be confirmed'}`,
      '',
      'Important Notice: All figures represent preliminary starting estimates only and do not constitute a binding quotation or contract until finalized by our engineering and executive team.',
      '',
      `Direct Executive Contact: ${COMPANY_CONFIG.founderCeo} · ${COMPANY_CONFIG.mobile}`,
      `Office: ${COMPANY_CONFIG.address.fullFormatted}`,
    ].join('\n');

    const customerHtml = `
      <div style="font-family:Inter,Arial,sans-serif;background:#0B1220;color:#E2E8F0;padding:24px;border-radius:12px;">
        ${renderOfficialEmailHeader('Official Solution Request Confirmation')}
        <p>Dear ${safeName},</p>
        <p>Your preliminary project summary has been registered with reference <strong>${escapeHtml(requestRecord.referenceCode)}</strong>.</p>
        <h4 style="color:#fff;">Selected Services</h4>
        <ul>${serviceRowsHtml}</ul>
        <p><strong>Preliminary Starting Investment:</strong> $${requestRecord.estimatedOneTimeStartingUsd.toLocaleString('en-US')} USD${
          requestRecord.estimatedMonthlyStartingUsd > 0
            ? ` + $${requestRecord.estimatedMonthlyStartingUsd.toLocaleString('en-US')}/month`
            : ''
        }</p>
        <p><strong>Target Timeline:</strong> ${safeTimeline}</p>
        <p style="font-size:12px;color:#94A3B8;border-top:1px solid #1E293B;padding-top:12px;">
          Note: All displayed figures represent preliminary starting estimates only and require formal engineering scoping before binding quotation.<br/>
          Questions? Contact ${escapeHtml(COMPANY_CONFIG.founderCeo)} at ${escapeHtml(COMPANY_CONFIG.mobile)}.
        </p>
      </div>
    `;

    const customerOutbox = await this.db.createOutboxRecord({
      dedupeKey: `sol-cust-${requestRecord.referenceCode}`,
      entityType: 'solution_request',
      entityReference: requestRecord.referenceCode,
      recipientEmail: requestRecord.email,
      notificationType: 'customer_confirmation',
      subject: customerSubject,
      htmlBody: customerHtml,
      textBody: customerText,
    });

    const customerStatus =
      customerOutbox.record.status === 'sent'
        ? 'sent'
        : await this.dispatchOutboxItem(customerOutbox.record, correlationId);

    // 2. Admin Notification Email
    const adminSubject = `[New Solution Request] ${requestRecord.referenceCode} — ${requestRecord.company}`;
    const adminText = [
      `Reference Code: ${requestRecord.referenceCode}`,
      `Submitted: ${requestRecord.createdAt}`,
      `Client: ${requestRecord.fullName} (${requestRecord.email} | ${requestRecord.contactNumber})`,
      `Organization: ${requestRecord.company}`,
      `Target Timeline: ${requestRecord.targetTimeline || 'Not specified'}`,
      `Preliminary Starting Estimate: $${requestRecord.estimatedOneTimeStartingUsd.toLocaleString('en-US')} USD (+ $${requestRecord.estimatedMonthlyStartingUsd.toLocaleString('en-US')}/mo)`,
      '',
      'Selected Services:',
      servicesText,
      '',
      'Project Notes:',
      requestRecord.projectDescription,
    ].join('\n');

    const adminHtml = `
      <div style="font-family:Inter,Arial,sans-serif;background:#0F172A;color:#E2E8F0;padding:24px;border-radius:12px;">
        ${renderOfficialEmailHeader(`New Client Solution Request: ${requestRecord.referenceCode}`)}
        <p><strong>Name:</strong> ${safeName}<br/>
        <strong>Email:</strong> ${safeEmail}<br/>
        <strong>Phone:</strong> ${safePhone}<br/>
        <strong>Organization:</strong> ${safeOrg}<br/>
        <strong>Timeline:</strong> ${safeTimeline}<br/>
        <strong>Submitted:</strong> ${escapeHtml(requestRecord.createdAt)}</p>
        <h4>Selected Services</h4>
        <ul>${serviceRowsHtml}</ul>
        <p><strong>Preliminary Server Estimate:</strong> $${requestRecord.estimatedOneTimeStartingUsd.toLocaleString('en-US')} USD${
          requestRecord.estimatedMonthlyStartingUsd > 0
            ? ` + $${requestRecord.estimatedMonthlyStartingUsd.toLocaleString('en-US')}/mo`
            : ''
        }</p>
        <h4>Requirements Notes</h4>
        <p style="white-space:pre-line;background:#1E293B;padding:12px;border-radius:8px;">${safeNotes}</p>
      </div>
    `;

    const adminOutbox = await this.db.createOutboxRecord({
      dedupeKey: `sol-adm-${requestRecord.referenceCode}`,
      entityType: 'solution_request',
      entityReference: requestRecord.referenceCode,
      recipientEmail: this.adminInbox,
      notificationType: 'admin_alert',
      subject: adminSubject,
      htmlBody: adminHtml,
      textBody: adminText,
    });

    const adminStatus =
      adminOutbox.record.status === 'sent'
        ? 'sent'
        : await this.dispatchOutboxItem(adminOutbox.record, correlationId);

    const overallStatus: 'sent' | 'failed' | 'unconfigured' =
      customerStatus === 'sent' && adminStatus === 'sent'
        ? 'sent'
        : customerStatus === 'unconfigured' || adminStatus === 'unconfigured'
        ? 'unconfigured'
        : 'failed';

    await this.db.updateSolutionRequestEmailStatus(requestRecord.referenceCode, overallStatus);

    return { customerStatus, adminStatus, overallStatus };
  }

  public async enqueueAndSendAppointmentEmails(
    appointment: AppointmentRecord,
    correlationId?: string
  ): Promise<{
    customerStatus: EmailOutboxRecord['status'];
    adminStatus: EmailOutboxRecord['status'];
  }> {
    const isConfirmedCalendar = appointment.status === 'confirmed';
    const statusLabel = isConfirmedCalendar
      ? 'Calendar Appointment Confirmed'
      : 'Pending Scheduling Request';

    const subject = `Ophireum Consultation (${statusLabel}) [${appointment.referenceCode}]`;
    const htmlBody = `
      <div style="font-family:Inter,Arial,sans-serif;background:#0B1220;color:#E2E8F0;padding:24px;border-radius:12px;">
        ${renderOfficialEmailHeader(statusLabel)}
        <p>Reference Code: <strong>${escapeHtml(appointment.referenceCode)}</strong></p>
        <p>Client: ${escapeHtml(appointment.fullName)} (${escapeHtml(appointment.companyName)})<br/>
        Date: ${escapeHtml(appointment.scheduledDate)}<br/>
        Time Slot: ${escapeHtml(appointment.scheduledTimeSlot)} (${escapeHtml(appointment.clientTimezone)})<br/>
        Channel: ${escapeHtml(appointment.consultationType)}</p>
        ${
          appointment.meetingLink
            ? `<p>Meeting Link: <a href="${escapeHtml(appointment.meetingLink)}">${escapeHtml(appointment.meetingLink)}</a></p>`
            : `<p>A coordinator will confirm calendar invitation details with you shortly.</p>`
        }
      </div>
    `;
    const textBody = [
      `${statusLabel}: ${appointment.referenceCode}`,
      `Client: ${appointment.fullName} (${appointment.companyName})`,
      `Date: ${appointment.scheduledDate} | Slot: ${appointment.scheduledTimeSlot} (${appointment.clientTimezone})`,
      `Channel: ${appointment.consultationType}`,
      appointment.meetingLink ? `Meeting Link: ${appointment.meetingLink}` : 'Meeting link / final confirmation will be issued upon calendar review.',
    ].join('\n');

    const custOutbox = await this.db.createOutboxRecord({
      dedupeKey: `apt-cust-${appointment.referenceCode}`,
      entityType: 'appointment',
      entityReference: appointment.referenceCode,
      recipientEmail: appointment.email,
      notificationType: 'appointment_request',
      subject,
      htmlBody,
      textBody,
    });
    const customerStatus =
      custOutbox.record.status === 'sent'
        ? 'sent'
        : await this.dispatchOutboxItem(custOutbox.record, correlationId);

    const admOutbox = await this.db.createOutboxRecord({
      dedupeKey: `apt-adm-${appointment.referenceCode}`,
      entityType: 'appointment',
      entityReference: appointment.referenceCode,
      recipientEmail: this.adminInbox,
      notificationType: 'admin_alert',
      subject: `[Consultation Request] ${appointment.referenceCode} — ${appointment.scheduledDate} ${appointment.scheduledTimeSlot}`,
      htmlBody,
      textBody,
    });
    const adminStatus =
      admOutbox.record.status === 'sent'
        ? 'sent'
        : await this.dispatchOutboxItem(admOutbox.record, correlationId);

    return { customerStatus, adminStatus };
  }

  public async enqueueAndSendAppointmentUpdateEmails(
    appointment: AppointmentRecord,
    action: 'rescheduled' | 'cancelled' | 'confirmed',
    correlationId?: string
  ): Promise<{
    customerStatus: EmailOutboxRecord['status'];
    adminStatus: EmailOutboxRecord['status'];
  }> {
    const labelMap: Record<typeof action, string> = {
      rescheduled: 'Consultation Rescheduled',
      cancelled: 'Consultation Cancelled',
      confirmed: 'Consultation Confirmed',
    };
    const statusLabel = labelMap[action];
    const subject = `Ophireum Consultation Update (${statusLabel}) [${appointment.referenceCode}]`;
    const htmlBody = `
      <div style="font-family:Inter,Arial,sans-serif;background:#0B1220;color:#E2E8F0;padding:24px;border-radius:12px;">
        ${renderOfficialEmailHeader(statusLabel)}
        <p>Reference Code: <strong>${escapeHtml(appointment.referenceCode)}</strong></p>
        <p>Status: <strong>${escapeHtml(appointment.status)}</strong><br/>
        Date: ${escapeHtml(appointment.scheduledDate)}<br/>
        Time Slot: ${escapeHtml(appointment.scheduledTimeSlot)} (${escapeHtml(appointment.clientTimezone)})</p>
      </div>
    `;
    const textBody = `${statusLabel}: ${appointment.referenceCode}\nStatus: ${appointment.status}\nDate: ${appointment.scheduledDate} | Slot: ${appointment.scheduledTimeSlot}`;
    const dedupeSuffix = `${action}-${appointment.updatedAt}`;

    const custOutbox = await this.db.createOutboxRecord({
      dedupeKey: `apt-upd-cust-${appointment.referenceCode}-${dedupeSuffix}`,
      entityType: 'appointment',
      entityReference: appointment.referenceCode,
      recipientEmail: appointment.email,
      notificationType: 'appointment_update',
      subject,
      htmlBody,
      textBody,
    });
    const customerStatus =
      custOutbox.record.status === 'sent'
        ? 'sent'
        : await this.dispatchOutboxItem(custOutbox.record, correlationId);

    const admOutbox = await this.db.createOutboxRecord({
      dedupeKey: `apt-upd-adm-${appointment.referenceCode}-${dedupeSuffix}`,
      entityType: 'appointment',
      entityReference: appointment.referenceCode,
      recipientEmail: this.adminInbox,
      notificationType: 'admin_alert',
      subject: `[${statusLabel}] ${appointment.referenceCode}`,
      htmlBody,
      textBody,
    });
    const adminStatus =
      admOutbox.record.status === 'sent'
        ? 'sent'
        : await this.dispatchOutboxItem(admOutbox.record, correlationId);

    return { customerStatus, adminStatus };
  }

  public async processResendWebhookEvent(event: {
    type?: string;
    data?: { email_id?: string; bounce_type?: string; reason?: string };
  }): Promise<{ updated: boolean; mappedStatus?: EmailOutboxRecord['status'] }> {
    const emailId = event?.data?.email_id;
    const type = String(event?.type || '').toLowerCase();
    if (!emailId || !this.db.updateOutboxByProviderReference) {
      return { updated: false };
    }
    const statusMap: Record<string, EmailOutboxRecord['status']> = {
      'email.sent': 'provider_accepted',
      'email.delivered': 'delivered',
      'email.bounced': 'bounced',
      'email.delivery_delayed': 'retrying',
      'email.complained': 'failed',
      'email.failed': 'failed',
    };
    const mappedStatus = statusMap[type];
    if (!mappedStatus) {
      return { updated: false };
    }
    const updated = await this.db.updateOutboxByProviderReference(
      emailId,
      mappedStatus,
      event?.data?.reason || event?.data?.bounce_type
    );
    return { updated, mappedStatus };
  }

  public async processRetryQueue(limit = 20): Promise<number> {
    const items = await this.db.listRetryableOutbox(limit);
    let processed = 0;
    for (const item of items) {
      if (this.isAlreadyDispatchedOrDelivered(item.status)) {
        continue;
      }
      await this.dispatchOutboxItem(item);
      processed += 1;
    }
    return processed;
  }

  public async getOutboxOverview(options?: {
    status?: EmailOutboxRecord['status'];
    limit?: number;
  }): Promise<{
    summary: {
      total: number;
      queued: number;
      dispatched: number;
      delivered: number;
      retrying: number;
      bounced: number;
      failed: number;
      deadLettered: number;
      unconfigured: number;
      deliveryVerificationNote: string;
    };
    records: Array<
      Omit<EmailOutboxRecord, 'htmlBody' | 'textBody'> & {
        isDeadLettered: boolean;
        deliveryPhase: 'queued' | 'dispatched' | 'delivered' | 'bounced' | 'retrying' | 'failed' | 'unconfigured';
      }
    >;
  }> {
    const allRecords = this.db.listOutboxRecords
      ? await this.db.listOutboxRecords({ limit: 200 }).catch(() => [])
      : [];
    const filtered = options?.status
      ? allRecords.filter((r) => r.status === options.status)
      : allRecords;
    const limit = Math.min(200, Math.max(1, options?.limit ?? 50));

    const summary = {
      total: allRecords.length,
      queued: allRecords.filter((r) => r.status === 'queued').length,
      dispatched: allRecords.filter((r) => r.status === 'sent' || r.status === 'provider_accepted').length,
      delivered: allRecords.filter((r) => r.status === 'delivered').length,
      retrying: allRecords.filter((r) => r.status === 'retrying').length,
      bounced: allRecords.filter((r) => r.status === 'bounced').length,
      failed: allRecords.filter((r) => r.status === 'failed').length,
      deadLettered: allRecords.filter(
        (r) => r.status === 'failed' && r.deliveryAttempts >= TransactionalEmailService.MAX_DELIVERY_ATTEMPTS
      ).length,
      unconfigured: allRecords.filter((r) => r.status === 'unconfigured').length,
      deliveryVerificationNote:
        'dispatched means provider accepted the API call; delivered is recorded exclusively upon verified provider webhook confirmation.',
    };

    const records = filtered.slice(0, limit).map(({ htmlBody: _h, textBody: _t, ...rest }) => ({
      ...rest,
      isDeadLettered:
        rest.status === 'failed' && rest.deliveryAttempts >= TransactionalEmailService.MAX_DELIVERY_ATTEMPTS,
      deliveryPhase:
        rest.status === 'sent' || rest.status === 'provider_accepted'
          ? ('dispatched' as const)
          : rest.status,
    }));

    return { summary, records };
  }

  public async requeueAndDispatchOutboxRecord(
    id: string,
    correlationId?: string
  ): Promise<{
    ok: boolean;
    statusCode: number;
    error?: string;
    status?: EmailOutboxRecord['status'];
    record?: Omit<EmailOutboxRecord, 'htmlBody' | 'textBody'>;
  }> {
    if (!this.db.getOutboxRecordById || !this.db.resetOutboxForManualRetry) {
      return {
        ok: false,
        statusCode: 503,
        error: 'Durable outbox inspection is unavailable on the active database adapter.',
      };
    }
    const existing = await this.db.getOutboxRecordById(id);
    if (!existing) {
      return { ok: false, statusCode: 404, error: 'Outbox email record not found.' };
    }
    if (this.isAlreadyDispatchedOrDelivered(existing.status)) {
      return {
        ok: false,
        statusCode: 409,
        error: `Duplicate send blocked: email ${id} is already in "${existing.status}" state.`,
      };
    }
    const reset = await this.db.resetOutboxForManualRetry(id);
    if (!reset) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Email record could not be transitioned into retrying state.',
      };
    }
    const newStatus = await this.dispatchOutboxItem(reset, correlationId);
    const refreshed = (await this.db.getOutboxRecordById(id)) || reset;
    const { htmlBody: _h, textBody: _t, ...safeRecord } = refreshed;
    return {
      ok: true,
      statusCode: 200,
      status: newStatus,
      record: safeRecord,
    };
  }

  private buildPortalEmailHtml(headerSubtitle: string, bodyHtml: string): string {
    return `
      <div style="font-family:Inter,Arial,sans-serif;background:#0B1220;color:#E2E8F0;padding:24px;border-radius:12px;">
        ${renderOfficialEmailHeader(headerSubtitle)}
        ${bodyHtml}
        <p style="font-size:12px;color:#94A3B8;border-top:1px solid #1E293B;padding-top:12px;margin-top:20px;">
          OPHIREUM MULTIMEDIA PRODUCTION · ${escapeHtml(COMPANY_CONFIG.address.fullFormatted)}<br/>
          Support &amp; Executive Contact: ${escapeHtml(COMPANY_CONFIG.mobile)}
        </p>
      </div>
    `;
  }

  private async enqueuePortalTransactionalEmail(input: {
    dedupeKey: string;
    entityType: 'solution_request' | 'appointment';
    entityReference: string;
    recipientEmail: string;
    notificationType: EmailOutboxRecord['notificationType'];
    headerSubtitle: string;
    subject: string;
    bodyHtml: string;
    textBody: string;
    storedBodyHtml?: string;
    storedTextBody?: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const liveHtmlBody = this.buildPortalEmailHtml(input.headerSubtitle, input.bodyHtml);
    const persistedHtmlBody = input.storedBodyHtml
      ? this.buildPortalEmailHtml(input.headerSubtitle, input.storedBodyHtml)
      : liveHtmlBody;
    const persistedTextBody = input.storedTextBody ?? input.textBody;

    const outbox = await this.db.createOutboxRecord({
      dedupeKey: input.dedupeKey,
      entityType: input.entityType,
      entityReference: input.entityReference,
      recipientEmail: input.recipientEmail,
      notificationType: input.notificationType,
      subject: input.subject,
      htmlBody: persistedHtmlBody,
      textBody: persistedTextBody,
    });
    return outbox.record.status === 'sent'
      ? 'sent'
      : await this.dispatchOutboxItem(
          outbox.record,
          input.correlationId,
          input.storedBodyHtml || input.storedTextBody
            ? { htmlBody: liveHtmlBody, textBody: input.textBody }
            : undefined
        );
  }

  public async enqueueAndSendRegistrationVerificationEmail(input: {
    userId: string;
    email: string;
    fullName: string;
    verificationToken: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const safeName = escapeHtml(input.fullName);
    const safeToken = escapeHtml(input.verificationToken);
    const tokenDigest = crypto.createHash('sha256').update(input.verificationToken).digest('hex').slice(0, 12);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `reg-verify-${input.userId}-${tokenDigest}`,
      entityType: 'solution_request',
      entityReference: input.userId,
      recipientEmail: input.email,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Verify Your OPHIREUM Client Portal Account',
      subject: 'Verify Your OPHIREUM Client Portal Email Address',
      bodyHtml: `<p>Welcome ${safeName},</p><p>Use the verification code below inside the OPHIREUM Client Portal to confirm your email address:</p><p style="font-family:monospace;font-size:15px;color:#00C2C7;background:#111827;padding:12px;border-radius:8px;">${safeToken}</p>`,
      textBody: `Welcome ${input.fullName},\n\nVerify your OPHIREUM Client Portal account using token: ${input.verificationToken}`,
      storedBodyHtml: `<p>Welcome ${safeName},</p><p>Verification token dispatched out-of-band [REDACTED_VERIFICATION_TOKEN].</p>`,
      storedTextBody: `Welcome ${input.fullName},\n\nVerification token dispatched out-of-band [REDACTED_VERIFICATION_TOKEN].`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendPasswordResetEmail(input: {
    userId: string;
    email: string;
    resetToken: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const tokenDigest = crypto.createHash('sha256').update(input.resetToken).digest('hex').slice(0, 12);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `pwd-reset-${input.userId}-${tokenDigest}`,
      entityType: 'solution_request',
      entityReference: input.userId,
      recipientEmail: input.email,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Password Recovery Request',
      subject: 'OPHIREUM Account Password Reset Instructions',
      bodyHtml: `<p>A password reset was requested for your OPHIREUM Client Portal account.</p><p>Enter this single-use reset token (valid for 1 hour):</p><p style="font-family:monospace;font-size:15px;color:#00C2C7;background:#111827;padding:12px;border-radius:8px;">${escapeHtml(input.resetToken)}</p><p>If you did not request this, you can safely ignore this message.</p>`,
      textBody: `OPHIREUM Password Reset Token (valid 1 hour): ${input.resetToken}`,
      storedBodyHtml: `<p>A password reset was requested for your OPHIREUM Client Portal account.</p><p>Single-use recovery token delivered strictly in-flight: [REDACTED_RECOVERY_TOKEN]</p>`,
      storedTextBody: `OPHIREUM Password Reset Token (valid 1 hour): [REDACTED_RECOVERY_TOKEN]`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendOrderConfirmationEmail(input: {
    orderNumber: string;
    recipientEmail: string;
    currency: string;
    totalMinor: number;
    paymentStatus: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const formatted = `${input.currency} ${(input.totalMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `ord-conf-${input.orderNumber}`,
      entityType: 'solution_request',
      entityReference: input.orderNumber,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Order Confirmation',
      subject: `OPHIREUM Order Confirmed [${input.orderNumber}]`,
      bodyHtml: `<p>Your order <strong>${escapeHtml(input.orderNumber)}</strong> has been recorded.</p><p><strong>Total:</strong> ${escapeHtml(formatted)}<br/><strong>Payment Status:</strong> ${escapeHtml(input.paymentStatus)}</p>`,
      textBody: `Order ${input.orderNumber} recorded.\nTotal: ${formatted}\nPayment Status: ${input.paymentStatus}`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendPaymentReceiptEmail(input: {
    paymentReference: string;
    orderNumber: string;
    recipientEmail: string;
    currency: string;
    amountMinor: number;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const formatted = `${input.currency} ${(input.amountMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `pay-rcpt-${input.paymentReference}`,
      entityType: 'solution_request',
      entityReference: input.paymentReference,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Official Payment Receipt',
      subject: `OPHIREUM Payment Receipt [${input.paymentReference}]`,
      bodyHtml: `<p>We have verified payment for order <strong>${escapeHtml(input.orderNumber)}</strong>.</p><p><strong>Official Payment Reference:</strong> ${escapeHtml(input.paymentReference)}<br/><strong>Amount Paid:</strong> ${escapeHtml(formatted)}</p>`,
      textBody: `Payment verified for order ${input.orderNumber}.\nPayment Reference: ${input.paymentReference}\nAmount Paid: ${formatted}`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendProjectUpdateEmail(input: {
    projectReference: string;
    projectTitle: string;
    newStage: string;
    recipientEmail: string;
    eventId?: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const deterministicHash = crypto
      .createHash('sha256')
      .update(`${input.projectReference}|${input.newStage}|${input.recipientEmail.toLowerCase()}|${input.eventId || ''}`)
      .digest('hex')
      .slice(0, 16);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `proj-upd-${input.projectReference}-${deterministicHash}`,
      entityType: 'solution_request',
      entityReference: input.projectReference,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Project Stage Update',
      subject: `Project Update: ${input.projectTitle} [${input.projectReference}]`,
      bodyHtml: `<p>Your project <strong>${escapeHtml(input.projectTitle)}</strong> (${escapeHtml(input.projectReference)}) has moved to stage: <strong style="color:#00C2C7;">${escapeHtml(input.newStage)}</strong>.</p>`,
      textBody: `Project ${input.projectTitle} (${input.projectReference}) moved to stage: ${input.newStage}.`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendDeliverableReadyEmail(input: {
    projectReference: string;
    deliverableTitle: string;
    recipientEmail: string;
    eventId?: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const deterministicHash = crypto
      .createHash('sha256')
      .update(`${input.projectReference}|${input.deliverableTitle}|${input.recipientEmail.toLowerCase()}|${input.eventId || ''}`)
      .digest('hex')
      .slice(0, 16);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `deliv-ready-${input.projectReference}-${deterministicHash}`,
      entityType: 'solution_request',
      entityReference: input.projectReference,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Deliverable Ready for Review',
      subject: `Deliverable Ready: ${input.deliverableTitle} [${input.projectReference}]`,
      bodyHtml: `<p>A new deliverable <strong>${escapeHtml(input.deliverableTitle)}</strong> is ready for your review inside the OPHIREUM Client Portal under project ${escapeHtml(input.projectReference)}.</p>`,
      textBody: `Deliverable "${input.deliverableTitle}" is ready for review on project ${input.projectReference}.`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendSupportTicketReplyEmail(input: {
    ticketNumber: string;
    subject: string;
    replyPreview: string;
    recipientEmail: string;
    eventId?: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const deterministicHash = crypto
      .createHash('sha256')
      .update(`${input.ticketNumber}|${input.replyPreview.slice(0, 200)}|${input.recipientEmail.toLowerCase()}|${input.eventId || ''}`)
      .digest('hex')
      .slice(0, 16);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `ticket-reply-${input.ticketNumber}-${deterministicHash}`,
      entityType: 'solution_request',
      entityReference: input.ticketNumber,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Support Ticket Update',
      subject: `Re: ${input.subject} [${input.ticketNumber}]`,
      bodyHtml: `<p>Our support team responded to ticket <strong>${escapeHtml(input.ticketNumber)}</strong>:</p><blockquote style="background:#111827;border-left:3px solid #00C2C7;padding:12px;margin:12px 0;">${escapeHtml(input.replyPreview.slice(0, 600))}</blockquote>`,
      textBody: `Support reply on ${input.ticketNumber}:\n\n${input.replyPreview.slice(0, 600)}`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendAdminInvitationEmail(input: {
    invitationId: string;
    recipientEmail: string;
    fullName: string;
    role: string;
    invitedBy: string;
    inviteToken: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const portalUrl = (process.env.PUBLIC_SITE_URL || 'https://ophireummultimedia.com').replace(/\/$/, '');
    const inviteUrl = `${portalUrl}/admin?invite=${encodeURIComponent(input.inviteToken)}`;
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `admin-invite-${input.invitationId}`,
      entityType: 'solution_request',
      entityReference: `INV-${input.invitationId.slice(0, 8).toUpperCase()}`,
      recipientEmail: input.recipientEmail,
      notificationType: 'admin_alert',
      headerSubtitle: 'Administrator Access Invitation',
      subject: 'You are invited to the OPHIREUM NETWORK Command Center',
      bodyHtml: `<p>Hello ${escapeHtml(input.fullName)},</p><p>${escapeHtml(input.invitedBy)} invited you to join the <strong>OPHIREUM NETWORK Enterprise Command Center</strong> with role <strong>${escapeHtml(input.role)}</strong>.</p><p><a href="${escapeHtml(inviteUrl)}" style="display:inline-block;background:#00C2C7;color:#0A0F1A;font-weight:700;padding:10px 18px;border-radius:6px;text-decoration:none;">Activate Administrator Account</a></p><p style="color:#94A3B8;font-size:12px;">This single-use invitation link expires in 48 hours. Never forward it to anyone.</p>`,
      textBody: `Hello ${input.fullName},\n\nYou were invited by ${input.invitedBy} to join the OPHIREUM NETWORK Command Center (role: ${input.role}).\nActivate your account: ${inviteUrl}\n\nThis single-use link expires in 48 hours.`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendAdminPasswordResetEmail(input: {
    recipientEmail: string;
    resetToken: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const portalUrl = (process.env.PUBLIC_SITE_URL || 'https://ophireummultimedia.com').replace(/\/$/, '');
    const resetUrl = `${portalUrl}/admin?reset=${encodeURIComponent(input.resetToken)}`;
    const tokenFingerprint = crypto.createHash('sha256').update(input.resetToken).digest('hex').slice(0, 12);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `admin-reset-${tokenFingerprint}`,
      entityType: 'solution_request',
      entityReference: `ADMRST-${tokenFingerprint.toUpperCase()}`,
      recipientEmail: input.recipientEmail,
      notificationType: 'admin_alert',
      headerSubtitle: 'Administrator Password Recovery',
      subject: 'OPHIREUM Command Center — Password Recovery Request',
      bodyHtml: `<p>A password recovery request was submitted for your OPHIREUM NETWORK administrator account.</p><p><a href="${escapeHtml(resetUrl)}" style="display:inline-block;background:#00C2C7;color:#0A0F1A;font-weight:700;padding:10px 18px;border-radius:6px;text-decoration:none;">Reset Administrator Password</a></p><p style="color:#94A3B8;font-size:12px;">This single-use link expires in 60 minutes. If you did not request this, contact security immediately.</p>`,
      textBody: `Password recovery requested for your OPHIREUM NETWORK administrator account.\nReset link (expires in 60 minutes): ${resetUrl}`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendClientAccountStatusEmail(input: {
    userId: string;
    recipientEmail: string;
    status: 'approved' | 'suspended' | 'reinstated' | 'terminated';
    reason?: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const labels: Record<typeof input.status, string> = {
      approved: 'Account Approved & Active',
      suspended: 'Account Access Suspended',
      reinstated: 'Account Access Reinstated',
      terminated: 'Account Closed',
    };
    const stamp = Date.now().toString(36);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `client-status-${input.userId}-${input.status}-${stamp}`,
      entityType: 'solution_request',
      entityReference: `ACC-${input.userId.slice(0, 8).toUpperCase()}`,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: labels[input.status],
      subject: `OPHIREUM Client Portal — ${labels[input.status]}`,
      bodyHtml: `<p>Your OPHIREUM MULTIMEDIA PRODUCTION Client Portal account status has been updated to <strong>${escapeHtml(labels[input.status])}</strong>.</p>${input.reason ? `<p><strong>Reference Note:</strong> ${escapeHtml(input.reason)}</p>` : ''}<p style="color:#94A3B8;font-size:12px;">Questions? Contact contact@ophireummultimedia.com.</p>`,
      textBody: `Your OPHIREUM Client Portal account status is now: ${labels[input.status]}.${input.reason ? `\nNote: ${input.reason}` : ''}`,
      correlationId: input.correlationId,
    });
  }

  public async enqueueAndSendCorporateReplyEmail(input: {
    threadCode: string;
    recipientEmail: string;
    subject: string;
    bodyText: string;
    correlationId?: string;
  }): Promise<EmailOutboxRecord['status']> {
    const hash = crypto.createHash('sha256').update(`${input.threadCode}|${input.bodyText.slice(0, 200)}|${Date.now()}`).digest('hex').slice(0, 12);
    return this.enqueuePortalTransactionalEmail({
      dedupeKey: `corp-reply-${input.threadCode}-${hash}`,
      entityType: 'solution_request',
      entityReference: input.threadCode,
      recipientEmail: input.recipientEmail,
      notificationType: 'customer_confirmation',
      headerSubtitle: 'Corporate Communications',
      subject: input.subject.startsWith('Re:') ? input.subject : `Re: ${input.subject}`,
      bodyHtml: `<p style="white-space:pre-line;">${escapeHtml(input.bodyText)}</p><hr style="border-color:#1F2937;margin:16px 0;"/><p style="color:#94A3B8;font-size:12px;">OPHIREUM MULTIMEDIA PRODUCTION · Reference ${escapeHtml(input.threadCode)} · contact@ophireummultimedia.com</p>`,
      textBody: `${input.bodyText}\n\n--\nOPHIREUM MULTIMEDIA PRODUCTION (${input.threadCode})\ncontact@ophireummultimedia.com`,
      correlationId: input.correlationId,
    });
  }
}
