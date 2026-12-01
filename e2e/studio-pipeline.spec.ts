import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';

test.describe('Master Recovery 35.2 — Multimedia Production Studio Pipeline (/admin/studio)', () => {
  test('validates creativeBrief min 10 chars, preserves inputs on error, applies templates, creates persisted project & runs lifecycle', async ({
    page,
  }) => {
    const email = process.env.ADMIN_BOOTSTRAP_EMAIL || 'e2e-admin@ophireum.test';
    const password = process.env.ADMIN_BOOTSTRAP_PASSWORD || 'OphireumE2EAdminPass!2026';

    // 1. Navigate directly to /admin/studio and authenticate
    await page.goto('/admin/studio');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');

    // Wait for Studio workspace to render
    await expect(page.getByText('Multimedia Production Studio Pipeline')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#studio-creative-brief')).toBeVisible();
    await expect(page.getByTestId('studio-brief-counter')).toContainText('0 / 3000 chars');

    // 2. Submit with short (< 10 chars) Creative Brief and verify validation + input preservation
    const testTitle = `E2E Studio Film ${Date.now()}`;
    await page.fill('#studio-title', testTitle);
    await page.fill('#studio-client-org', 'Clark Enterprise Group');
    await page.fill('#studio-creative-brief', 'Short'); // 5 chars < 10
    await expect(page.getByTestId('studio-brief-counter')).toContainText('5 / 3000 chars');
    await expect(page.getByTestId('studio-brief-counter')).toContainText('5 more required');

    await page.click('button:has-text("Create Studio Project")');
    await expect(page.getByText(/must be at least 10 characters/i).first()).toBeVisible();

    // Inputs MUST remain preserved after validation failure
    await expect(page.locator('#studio-title')).toHaveValue(testTitle);
    await expect(page.locator('#studio-client-org')).toHaveValue('Clark Enterprise Group');
    await expect(page.locator('#studio-creative-brief')).toHaveValue('Short');

    // 3. Verify reusable production templates populate creativeBrief & metadata
    await page.click('button:has-text("Corporate Brand Film")');
    await expect(page.getByTestId('studio-brief-counter')).toContainText('Ready');
    await page.fill('#studio-title', testTitle);
    await page.fill('#studio-client-org', 'Clark Enterprise Group');

    // 4. Submit valid studio project and verify creation notification + refreshed list
    await page.click('button:has-text("Create Studio Project")');
    await expect(page.getByText(/Created studio project OPM-STU-/i).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(testTitle).first()).toBeVisible();

    // 5. Verify complete production lifecycle tabs (Storyboard, Assets, Subtitles, Review & Approval)
    await page.click('button:has-text("Storyboard")');
    await expect(page.getByText('Scene 1')).toBeVisible();

    await page.click('button:has-text("Assets & Jobs")');
    await page.getByLabel('Asset type').selectOption('subtitles');
    await page.fill('#studio-asset-title', 'E2E Reference Captions');
    await page.fill('#studio-asset-storage', 'studio/e2e/reference.srt');
    const registered = page.waitForResponse(
      (response) => response.url().endsWith('/assets') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Register Asset', exact: true }).click();
    const assetResponse = await registered;
    expect(assetResponse.status()).toBe(201);
    const { asset } = await assetResponse.json();
    const fixture = '1\n00:00:00,000 --> 00:00:01,000\nStudio reference caption.\n';
    expect(asset).toMatchObject({
      providerStatus: 'uploaded_verified',
      byteLength: Buffer.byteLength(fixture),
      checksumSha256: createHash('sha256').update(fixture).digest('hex'),
    });
    await expect(page.getByText('uploaded_verified', { exact: true })).toBeVisible();

    await page.click('button:has-text("Subtitles (SRT)")');
    await page.click('button:has-text("Generate SRT Subtitles")');
    await expect(page.getByText('00:00:00,000 -->')).toBeVisible({ timeout: 10000 });

    await page.click('button:has-text("Review & Approval")');
    await page.fill('#studio-approval-note', 'E2E verified broadcast delivery ready.');
    await page.click('button:has-text("Approve for Delivery")');
    await expect(page.getByText(/Current Status:\s*approved.*Delivery Ready:\s*YES/i)).toBeVisible();

    // 6. Reload page and verify PostgreSQL persistence
    await page.reload();
    await page.getByRole('button', { name: new RegExp(testTitle) }).click();
    await page.getByRole('button', { name: 'Review & Approval', exact: true }).click();
    await expect(page.getByText(/Current Status:\s*approved.*Delivery Ready:\s*YES/i)).toBeVisible();
  });
});
