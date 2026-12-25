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

    // 5. Verify the complete lifecycle using the current accessible controls.
    // Wait for the creation/refresh cycle before mutating the new project.
    await expect(page.getByRole('button', { name: 'Create Studio Project', exact: true })).toBeEnabled();
    const projectRow = page.getByRole('button').filter({ hasText: testTitle });
    await expect(projectRow).toContainText('draft');

    await page.getByRole('button', { name: /^Storyboard \(/ }).click();
    await expect(page.getByText('Scene 1', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: /^Assets & Jobs \(/ }).click();
    const assetForm = page.locator('form').filter({ hasText: 'Register Versioned Asset / Queue Render Job' });
    await assetForm.locator('select').selectOption('master_export');
    await assetForm.getByPlaceholder('Asset / Deliverable Title').fill('E2E Final Broadcast Master');
    await assetForm.getByPlaceholder('Optional Private Storage Key (e.g., studio/cut-v1.mp4)').fill('studio/e2e/master-v1.mp4');
    const assetResponse = page.waitForResponse((res) =>
      res.request().method() === 'POST' && /\/api\/ai\/studio\/projects\/[^/]+\/assets$/.test(new URL(res.url()).pathname)
    );
    await assetForm.getByRole('button', { name: 'Register Asset', exact: true }).click();
    const registered = await assetResponse;
    expect(registered.status()).toBe(201);
    const registeredData = await registered.json();
    expect(registeredData.asset.kind).toBe('master_export');
    // This synthetic reference is not a verified uploaded media file.
    expect(registeredData.asset.providerStatus).toBe('unverified_storage_reference');
    await expect(page.getByText(/Registered master_export asset v/i).first()).toBeVisible();
    await expect(assetForm.getByRole('button', { name: 'Register Asset', exact: true })).toBeEnabled();
    await expect(projectRow).toContainText('in_review');

    await page.getByRole('button', { name: 'Subtitles (SRT)', exact: true }).click();
    const subtitleButton = page.getByRole('button', { name: 'Generate SRT Subtitles', exact: true });
    await subtitleButton.click();
    await expect(page.locator('pre').filter({ hasText: '00:00:00,000 -->' })).toBeVisible({ timeout: 10000 });
    await expect(subtitleButton).toBeEnabled();

    await page.getByRole('button', { name: 'Review & Approval', exact: true }).click();
    await page.getByPlaceholder('Add QA sign-off note or requested revision details...').fill('E2E synthetic lifecycle approval.');
    const approveButton = page.getByRole('button', { name: 'Approve for Delivery', exact: true });
    const approvalResponse = page.waitForResponse((res) =>
      res.request().method() === 'POST' && /\/api\/ai\/studio\/projects\/[^/]+\/approve$/.test(new URL(res.url()).pathname)
    );
    await approveButton.click();
    const approved = await approvalResponse;
    expect(approved.status()).toBe(200);
    const approvedData = await approved.json();
    expect(approvedData.project.approvalStatus).toBe('approved');
    expect(approvedData.project.deliveryReady).toBe(true);
    await expect(approveButton).toBeEnabled();
    await expect(projectRow).toContainText('DELIVERY READY');

    // 6. Reload and verify the specific project's persisted status and captions.
    await page.reload();
    await expect(projectRow).toContainText('DELIVERY READY', { timeout: 15000 });
    await projectRow.click();
    await expect(page.getByRole('heading', { name: testTitle, exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Subtitles (SRT)', exact: true }).click();
    await expect(page.locator('pre').filter({ hasText: '00:00:00,000 -->' })).toBeVisible();
  });
});
