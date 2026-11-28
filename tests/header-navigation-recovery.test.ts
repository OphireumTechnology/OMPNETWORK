import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import { COMPANY_CONFIG } from '../src/data/companyConfig';
import {
  INNOVATION_LEGACY_TO_CANONICAL,
  INNOVATION_WEBSITE_NAV,
  isDestinationActive,
  isPrimaryNavItemActive,
  MAIN_WEBSITE_NAV,
  NavigationDestination,
  normalizeInnovationPath,
} from '../src/components/navigation/navigationConfig';

const ROOT_DIR = process.cwd();

function collectDestinations(items: typeof MAIN_WEBSITE_NAV): NavigationDestination[] {
  const collected: NavigationDestination[] = [];
  for (const item of items) {
    if (item.kind === 'link' && item.target && item.targetType) {
      collected.push({
        id: item.id,
        label: item.label,
        href: item.href || item.target,
        targetType: item.targetType,
        target: item.target,
      });
    }
    if (item.overviewDestination) collected.push(item.overviewDestination);
    if (item.items) collected.push(...item.items);
    if (item.groups) {
      for (const group of item.groups) {
        collected.push(...group.items);
      }
    }
  }
  return collected;
}

describe('Master Header & Navigation Recovery 3.0 — Hierarchy, Route Integrity & Regression Checks', () => {
  it('consolidates Main Corporate Website navigation into 6 primary entries with Mega Menu groups and zero placeholder routes', () => {
    assert.deepEqual(
      MAIN_WEBSITE_NAV.map((i) => i.label),
      ['Home', 'Company', 'Solutions', 'AI Innovation', 'Resources', 'Contact']
    );

    const aiInnovation = MAIN_WEBSITE_NAV.find((i) => i.id === 'ai-innovation');
    assert.ok(aiInnovation);
    assert.equal(aiInnovation.kind, 'megamenu');
    assert.equal(aiInnovation.groups?.length, 4);
    assert.deepEqual(
      aiInnovation.groups?.map((g) => g.title),
      [
        'AI Business & Technology',
        'Research & Education',
        'Community & Governance',
        'Funding & Collaboration',
      ]
    );

    const validSections = new Set(['hero', 'about', 'services', 'portfolio', 'architecture', 'contact']);
    const allMainDestinations = collectDestinations(MAIN_WEBSITE_NAV);
    assert.ok(allMainDestinations.length >= 20);

    for (const dest of allMainDestinations) {
      assert.ok(dest.href && dest.href !== '#', `Placeholder href found on ${dest.id}`);
      if (dest.targetType === 'section') {
        assert.ok(validSections.has(dest.target), `Unknown section anchor "${dest.target}" on ${dest.id}`);
      } else {
        assert.ok(
          dest.target.startsWith('/innovation') ||
            dest.target.startsWith('/portal') ||
            dest.target.startsWith('/legal'),
          `Unexpected route target "${dest.target}" on ${dest.id}`
        );
      }
    }
  });

  it('consolidates AI Innovation Network into 5 primary categories covering all 15 canonical pages with zero duplicates', () => {
    assert.deepEqual(
      INNOVATION_WEBSITE_NAV.map((i) => i.label),
      ['Overview', 'Programs', 'Research & Resources', 'Funding & Partnerships', 'Events & Demos']
    );

    const destinations = collectDestinations(INNOVATION_WEBSITE_NAV);
    const paths = destinations.map((d) => d.target);
    const uniquePaths = new Set(paths);
    assert.equal(paths.length, 15, 'Innovation nav must expose all 15 canonical pages');
    assert.equal(uniquePaths.size, 15, 'Innovation nav must not duplicate pages across categories');

    const expected15CanonicalPaths = [
      '/innovation',
      '/innovation/business-ai',
      '/innovation/research',
      '/innovation/academy',
      '/innovation/workforce',
      '/innovation/community',
      '/innovation/responsible-ai',
      '/innovation/publications',
      '/innovation/case-studies',
      '/innovation/impact',
      '/innovation/funding',
      '/innovation/partnerships',
      '/innovation/apply',
      '/innovation/events',
      '/innovation/demos',
    ];
    for (const canonical of expected15CanonicalPaths) {
      assert.ok(uniquePaths.has(canonical), `Missing canonical innovation route ${canonical}`);
    }
  });

  it('normalizes legacy 1.0 innovation aliases and highlights exact parent category and active child item', () => {
    assert.equal(normalizeInnovationPath('/innovation/research-lab'), '/innovation/research');
    assert.equal(normalizeInnovationPath('/innovation/business-enablement/'), '/innovation/business-ai');
    assert.equal(normalizeInnovationPath('/innovation/impact-reports'), '/innovation/impact');
    assert.equal(normalizeInnovationPath('/innovation/workshops'), '/innovation/events');
    assert.equal(normalizeInnovationPath('/innovation/demo-center'), '/innovation/demos');
    assert.equal(Object.keys(INNOVATION_LEGACY_TO_CANONICAL).length, 5);

    const programsItem = INNOVATION_WEBSITE_NAV.find((i) => i.id === 'programs')!;
    const fundingItem = INNOVATION_WEBSITE_NAV.find((i) => i.id === 'funding-partnerships')!;
    const researchResourcesItem = INNOVATION_WEBSITE_NAV.find((i) => i.id === 'research-resources')!;

    // /innovation/research -> Programs active, Funding inactive
    assert.equal(isPrimaryNavItemActive(programsItem, { currentPath: '/innovation/research' }), true);
    assert.equal(isPrimaryNavItemActive(fundingItem, { currentPath: '/innovation/research' }), false);

    // Legacy alias /innovation/research-lab -> Programs active and AI Research Laboratory item active
    assert.equal(isPrimaryNavItemActive(programsItem, { currentPath: '/innovation/research-lab' }), true);
    const researchDest = programsItem.items!.find((i) => i.id === 'prog-research')!;
    assert.equal(isDestinationActive(researchDest, { currentPath: '/innovation/research-lab' }), true);

    // /innovation/funding -> Funding & Partnerships active, Programs inactive
    assert.equal(isPrimaryNavItemActive(fundingItem, { currentPath: '/innovation/funding' }), true);
    assert.equal(isPrimaryNavItemActive(programsItem, { currentPath: '/innovation/funding' }), false);

    // /innovation/impact-reports -> Research & Resources active
    assert.equal(isPrimaryNavItemActive(researchResourcesItem, { currentPath: '/innovation/impact-reports' }), true);
  });

  it('eliminates the defective horizontal scrollbar strip, preserves corporate identity, and wires accessibility & sticky scroll offsets', async () => {
    const [headerSrc, innovationLayoutSrc, dropdownSrc, drawerSrc, cssSrc] = await Promise.all([
      fs.readFile(path.join(ROOT_DIR, 'src/components/Header.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/innovation/InnovationLayout.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/components/navigation/NavigationDropdown.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/components/navigation/MobileNavigationDrawer.tsx'), 'utf8'),
      fs.readFile(path.join(ROOT_DIR, 'src/index.css'), 'utf8'),
    ]);

    // Defective horizontal scrolling secondary navigation strip must be completely removed
    assert.ok(
      !innovationLayoutSrc.includes('overflow-x-auto'),
      'InnovationLayout must not use an overflow-x-auto horizontal scrolling nav strip'
    );
    assert.ok(
      !headerSrc.includes('overflow-x-hidden'),
      'Header must fix overflow structurally rather than masking with overflow-x-hidden'
    );

    // Dedicated test IDs and accessibility attributes must be present
    assert.ok(headerSrc.includes('data-testid="main-corporate-header"'));
    assert.ok(headerSrc.includes('data-testid="action-enter-network"'));
    assert.ok(headerSrc.includes('data-testid="action-start-project"'));
    assert.ok(innovationLayoutSrc.includes('data-testid="innovation-header"'));
    assert.ok(innovationLayoutSrc.includes('data-testid="action-portal-workspace"'));
    assert.ok(innovationLayoutSrc.includes('data-testid="action-apply-now"'));

    // Dropdown & Drawer accessibility invariants
    assert.ok(dropdownSrc.includes('aria-expanded={isOpen}'));
    assert.ok(dropdownSrc.includes('aria-haspopup="menu"'));
    assert.ok(dropdownSrc.includes("event.key === 'Escape'"));
    assert.ok(drawerSrc.includes('aria-modal="true"'));
    assert.ok(drawerSrc.includes("document.body.style.overflow = 'hidden'"));

    // Sticky scroll-margin-top offsets & reduced motion compliance
    assert.ok(cssSrc.includes('scroll-margin-top'));
    assert.ok(cssSrc.includes('prefers-reduced-motion: reduce'));

    // Official corporate identity preserved untouched
    assert.equal(COMPANY_CONFIG.name, 'OPHIREUM MULTIMEDIA PRODUCTION');
    assert.equal(COMPANY_CONFIG.founderCeo, 'Dhenze Languisan');
    assert.equal(COMPANY_CONFIG.mobile, '+63 917 966 8814');
    assert.equal(COMPANY_CONFIG.dti.registrationNo, '7567003');
  });
});
