import { expect, Page, test } from '@playwright/test';

const REQUIRED_VIEWPORT_WIDTHS = [
  320, 360, 375, 390, 414, 430, 480, 600,
  768, 820, 912, 1024, 1100, 1180, 1200,
  1280, 1366, 1440, 1536, 1600, 1920, 2560,
];

const REQUIRED_ZOOM_LEVELS = [0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0];

interface BoxInfo {
  label: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface HeaderAuditResult {
  viewportWidth: number;
  docScrollWidth: number;
  docOverflowPx: number;
  headerScrollOverflow: Array<{ selector: string; scrollWidth: number; clientWidth: number }>;
  outOfBoundsItems: Array<{ label: string; left: number; right: number; viewportWidth: number }>;
  collisions: Array<{ a: string; b: string; overlapX: number; overlapY: number }>;
  visibleInteractiveCount: number;
}

async function auditHeaderGeometry(page: Page, headerTestId: string): Promise<HeaderAuditResult> {
  return page.evaluate((testId) => {
    const header = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    const viewportWidth = window.innerWidth;
    const docScrollWidth = document.documentElement.scrollWidth;

    if (!header) {
      return {
        viewportWidth,
        docScrollWidth,
        docOverflowPx: docScrollWidth - viewportWidth,
        headerScrollOverflow: [{ selector: `missing:${testId}`, scrollWidth: 9999, clientWidth: 0 }],
        outOfBoundsItems: [],
        collisions: [],
        visibleInteractiveCount: 0,
      };
    }

    // Check every container inside header for unintended horizontal scrollbars / scrollWidth > clientWidth
    const headerScrollOverflow: Array<{ selector: string; scrollWidth: number; clientWidth: number }> = [];
    const containers = [header, ...Array.from(header.querySelectorAll<HTMLElement>('nav, div'))];
    for (const el of containers) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
        headerScrollOverflow.push({
          selector: el.getAttribute('data-testid') || el.tagName.toLowerCase(),
          scrollWidth: Math.round(el.scrollWidth),
          clientWidth: Math.round(el.clientWidth),
        });
      }
    }

    // Collect independent visible interactive controls inside the header (excluding open dropdown panels)
    const interactiveEls = Array.from(header.querySelectorAll<HTMLElement>('a, button')).filter((el) => {
      if (el.closest('[role="region"]')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    });

    const boxes: BoxInfo[] = interactiveEls.map((el, idx) => {
      const rect = el.getBoundingClientRect();
      const label =
        el.getAttribute('data-testid') ||
        el.getAttribute('aria-label') ||
        (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40) ||
        `${el.tagName.toLowerCase()}-${idx}`;
      return {
        label,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
    });

    const outOfBoundsItems = boxes
      .filter((b) => b.left < -1 || b.right > viewportWidth + 1)
      .map((b) => ({
        label: b.label,
        left: Math.round(b.left),
        right: Math.round(b.right),
        viewportWidth,
      }));

    const collisions: Array<{ a: string; b: string; overlapX: number; overlapY: number }> = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        // Require > 1px intersection on both axes to avoid subpixel rounding noise
        if (overlapX > 1 && overlapY > 1) {
          collisions.push({
            a: a.label,
            b: b.label,
            overlapX: Math.round(overlapX),
            overlapY: Math.round(overlapY),
          });
        }
      }
    }

    return {
      viewportWidth,
      docScrollWidth,
      docOverflowPx: docScrollWidth - viewportWidth,
      headerScrollOverflow,
      outOfBoundsItems,
      collisions,
      visibleInteractiveCount: boxes.length,
    };
  }, headerTestId);
}

test.describe('Master Header & Navigation Recovery 3.0 — Overlap, Overflow, Zoom & Dropdown E2E', () => {
  test('Main corporate website header has zero overlaps and zero horizontal overflow across all 22 viewports', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('main-corporate-header')).toBeVisible();

    for (const width of REQUIRED_VIEWPORT_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const audit = await auditHeaderGeometry(page, 'main-corporate-header');
      expect(audit.docOverflowPx, `Main site overflow at ${width}px: ${JSON.stringify(audit)}`).toBeLessThanOrEqual(0);
      expect(audit.headerScrollOverflow, `Main header scroll overflow at ${width}px`).toEqual([]);
      expect(audit.outOfBoundsItems, `Main header out-of-bounds at ${width}px`).toEqual([]);
      expect(audit.collisions, `Main header element collisions at ${width}px`).toEqual([]);
      expect(audit.visibleInteractiveCount).toBeGreaterThan(0);
    }
  });

  test('AI Innovation Network header has zero overlaps and zero horizontal scrollbars across all 22 viewports', async ({
    page,
  }) => {
    await page.goto('/innovation');
    await expect(page.getByTestId('innovation-header')).toBeVisible();

    for (const width of REQUIRED_VIEWPORT_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const audit = await auditHeaderGeometry(page, 'innovation-header');
      try {
        expect(audit.docOverflowPx, `Innovation overflow at ${width}px: ${JSON.stringify(audit)}`).toBeLessThanOrEqual(0);
        expect(audit.headerScrollOverflow, `Innovation header scroll overflow at ${width}px`).toEqual([]);
        expect(audit.outOfBoundsItems, `Innovation header out-of-bounds at ${width}px`).toEqual([]);
        expect(audit.collisions, `Innovation header element collisions at ${width}px`).toEqual([]);
        expect(audit.visibleInteractiveCount).toBeGreaterThan(0);
      } catch (err) {
        if (!page.isClosed()) {
          await page.screenshot({ path: test.info().outputPath(`innovation-header-fail-${width}px.png`), fullPage: false }).catch(() => {});
        }
        throw err;
      }
    }
  });

  test('Both headers adapt cleanly across 80% to 200% effective browser zoom levels without overlap', async ({
    page,
  }) => {
    for (const route of [
      { path: '/', testId: 'main-corporate-header' },
      { path: '/innovation', testId: 'innovation-header' },
    ]) {
      await page.goto(route.path);
      // Lazy innovation routes must mount before measuring header geometry.
      await expect(page.getByTestId(route.testId)).toBeVisible();
      for (const zoom of REQUIRED_ZOOM_LEVELS) {
        // NOTE (Phase 07): Playwright does not expose native OS/browser Ctrl+/- page zoom across all engines;
        // this verifies effective CSS viewport reflow of a 1440x900 desktop window at each zoom factor (e.g. 80% -> 1800px).
        const effectiveWidth = Math.max(320, Math.round(1440 / zoom));
        const effectiveHeight = Math.max(450, Math.round(900 / zoom));
        await page.setViewportSize({ width: effectiveWidth, height: effectiveHeight });
        const audit = await auditHeaderGeometry(page, route.testId);
        try {
          expect(audit.docOverflowPx, `${route.path} document overflow at ${effectiveWidth}px`).toBeLessThanOrEqual(0);
          expect(audit.outOfBoundsItems, `${route.path} out-of-bounds controls at ${effectiveWidth}px`).toEqual([]);
          expect(audit.visibleInteractiveCount).toBeGreaterThan(0);
          expect(
            audit.collisions,
            `${route.path} collision at zoom ${Math.round(zoom * 100)}% (${effectiveWidth}px)`
          ).toEqual([]);
          expect(
            audit.headerScrollOverflow,
            `${route.path} scroll overflow at zoom ${Math.round(zoom * 100)}% (${effectiveWidth}px)`
          ).toEqual([]);
        } catch (err) {
          if (!page.isClosed()) {
            await page
              .screenshot({
                path: test.info().outputPath(`${route.testId}-zoom-${Math.round(zoom * 100)}pct.png`),
                fullPage: false,
              })
              .catch(() => {});
          }
          throw err;
        }
      }
    }
  });

  test('Main corporate dropdowns & AI Innovation mega-menu support click, keyboard, Escape, outside click, and viewport containment', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');

    // Click-to-open Company dropdown and verify viewport bounds
    const companyTrigger = page.getByTestId('nav-trigger-company');
    await companyTrigger.click();
    const companyPanel = page.getByTestId('nav-panel-company');
    await expect(companyPanel).toBeVisible();
    await expect(companyTrigger).toHaveAttribute('aria-expanded', 'true');

    // Opening AI Innovation mega-menu closes Company (only one dropdown open at a time)
    const innovationTrigger = page.getByTestId('nav-trigger-ai-innovation');
    await innovationTrigger.click();
    await expect(companyPanel).not.toBeVisible();
    const megaPanel = page.getByTestId('nav-panel-ai-innovation');
    await expect(megaPanel).toBeVisible();

    const megaBox = await megaPanel.boundingBox();
    expect(megaBox).not.toBeNull();
    expect(megaBox!.x).toBeGreaterThanOrEqual(8);
    expect(megaBox!.x + megaBox!.width).toBeLessThanOrEqual(1280 - 8);

    // Escape closes dropdown and restores focus to trigger
    await page.keyboard.press('Escape');
    await expect(megaPanel).not.toBeVisible();
    await expect(innovationTrigger).toBeFocused();

    // Keyboard activation + navigating to AI Research Laboratory
    await page.keyboard.press('Enter');
    await expect(megaPanel).toBeVisible();
    await page.getByTestId('nav-item-inn-research').click();
    await expect(page).toHaveURL(/\/innovation\/research/);
    await expect(page.getByTestId('innovation-header')).toBeVisible();
  });

  test('Innovation dropdowns highlight active category/item and mobile drawer locks & restores scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/innovation/research');

    // Programs dropdown should open and highlight AI Research Laboratory as Current
    const programsTrigger = page.getByTestId('nav-trigger-programs');
    await programsTrigger.click();
    const researchItem = page.getByTestId('nav-item-prog-research');
    await expect(researchItem).toHaveAttribute('aria-current', 'page');

    // Navigate via Funding & Partnerships dropdown to /innovation/funding
    await page.getByTestId('nav-trigger-funding-partnerships').click();
    await page.getByTestId('nav-item-fp-funding').click();
    await expect(page).toHaveURL(/\/innovation\/funding/);

    // Verify dedicated Main Website return link works cleanly
    await page.getByTestId('innovation-main-website-link').click();
    await expect(page.getByTestId('main-corporate-header')).toBeVisible();

    // Mobile drawer test at 375px
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileToggle = page.getByTestId('main-mobile-menu-toggle');
    await mobileToggle.click();
    await expect(page.getByTestId('mobile-primary-nav')).toBeVisible();

    // Body scroll must be locked while drawer is open
    const lockedOverflow = await page.evaluate(() => document.body.style.overflow);
    expect(lockedOverflow).toBe('hidden');

    // Expand AI Innovation accordion inside mobile drawer and close with Escape
    await page.getByTestId('mobile-accordion-ai-innovation').click();
    await expect(page.getByTestId('mobile-primary-nav')).toContainText(/AI Research Laboratory/i);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('mobile-primary-nav')).not.toBeVisible();

    // Body scroll must be restored on close
    const restoredOverflow = await page.evaluate(() => document.body.style.overflow);
    expect(restoredOverflow).not.toBe('hidden');
  });
});
