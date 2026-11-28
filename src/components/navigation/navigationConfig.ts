export type NavigationTargetType = 'section' | 'route';

export interface NavigationDestination {
  id: string;
  label: string;
  description?: string;
  href: string;
  targetType: NavigationTargetType;
  target: string; // sectionId for 'section' (e.g. 'services') or path for 'route' (e.g. '/innovation/research')
  legacyPaths?: string[];
}

export interface NavigationGroup {
  id: string;
  title: string;
  items: NavigationDestination[];
}

export interface PrimaryNavItem {
  id: string;
  label: string;
  kind: 'link' | 'dropdown' | 'megamenu';
  href?: string;
  targetType?: NavigationTargetType;
  target?: string;
  /** Optional top overview destination shown above mega-menu columns */
  overviewDestination?: NavigationDestination;
  items?: NavigationDestination[];
  groups?: NavigationGroup[];
  panelWidthClass?: string;
}

/** Normalize legacy 1.0 innovation paths to canonical 2.0 routes for consistent active highlighting */
export const INNOVATION_LEGACY_TO_CANONICAL: Record<string, string> = {
  '/innovation/business-enablement': '/innovation/business-ai',
  '/innovation/research-lab': '/innovation/research',
  '/innovation/impact-reports': '/innovation/impact',
  '/innovation/workshops': '/innovation/events',
  '/innovation/demo-center': '/innovation/demos',
};

export function normalizeInnovationPath(rawPath: string): string {
  const clean = rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath;
  return INNOVATION_LEGACY_TO_CANONICAL[clean] ?? clean;
}

/**
 * Main Corporate Website Navigation (https://ophireummultimedia.com/)
 * Consolidated into 6 clear primary entries per Master Header & Navigation Recovery 3.0.
 */
export const MAIN_WEBSITE_NAV: PrimaryNavItem[] = [
  {
    id: 'home',
    label: 'Home',
    kind: 'link',
    href: '#hero',
    targetType: 'section',
    target: 'hero',
  },
  {
    id: 'company',
    label: 'Company',
    kind: 'dropdown',
    panelWidthClass: 'w-[292px]',
    items: [
      {
        id: 'about-ophireum',
        label: 'About OPHIREUM & Leadership',
        description: 'Corporate profile, executive leadership, and DTI governance',
        href: '#about',
        targetType: 'section',
        target: 'about',
      },
      {
        id: 'legal-privacy',
        label: 'Privacy & Data Governance',
        description: 'RA 10173 Data Privacy Policy and trust documentation',
        href: '/legal/privacy-policy',
        targetType: 'route',
        target: '/legal/privacy-policy',
      },
      {
        id: 'legal-ai-disclosure',
        label: 'AI Transparency Disclosure',
        description: 'Responsible AI disclosures and human oversight standards',
        href: '/legal/ai-disclosure',
        targetType: 'route',
        target: '/legal/ai-disclosure',
      },
    ],
  },
  {
    id: 'solutions',
    label: 'Solutions',
    kind: 'dropdown',
    panelWidthClass: 'w-[304px]',
    items: [
      {
        id: 'services',
        label: 'Services Marketplace',
        description: 'Multimedia production, AI engineering, and 78 business services',
        href: '#services',
        targetType: 'section',
        target: 'services',
      },
      {
        id: 'portfolio',
        label: 'Portfolio Showcases',
        description: 'Delivered creative technology and enterprise platforms',
        href: '#portfolio',
        targetType: 'section',
        target: 'portfolio',
      },
      {
        id: 'enterprise-suite',
        label: 'Enterprise Suite Architecture',
        description: 'Client portal, AI development studio, and 25 enterprise agents',
        href: '#architecture',
        targetType: 'section',
        target: 'architecture',
      },
      {
        id: 'client-portal',
        label: 'Client Portal Workspace',
        description: 'Orders, project milestones, files, billing, and support',
        href: '/portal',
        targetType: 'route',
        target: '/portal',
      },
    ],
  },
  {
    id: 'ai-innovation',
    label: 'AI Innovation',
    kind: 'megamenu',
    overviewDestination: {
      id: 'innovation-overview',
      label: 'AI Innovation Network Overview',
      description: 'Explore all six program divisions, 18 innovation agents, and funding programs',
      href: '/innovation',
      targetType: 'route',
      target: '/innovation',
    },
    groups: [
      {
        id: 'group-a-business-tech',
        title: 'AI Business & Technology',
        items: [
          {
            id: 'inn-business-ai',
            label: 'AI Business Enablement',
            description: 'Readiness diagnostics and operational AI adoption',
            href: '/innovation/business-ai',
            targetType: 'route',
            target: '/innovation/business-ai',
            legacyPaths: ['/innovation/business-enablement'],
          },
          {
            id: 'inn-workforce',
            label: 'AI Workforce Innovation',
            description: '18 governed innovation agents with human approval',
            href: '/innovation/workforce',
            targetType: 'route',
            target: '/innovation/workforce',
          },
          {
            id: 'inn-demos',
            label: 'AI Demonstration Center',
            description: 'Interactive diagnostics and live solution previews',
            href: '/innovation/demos',
            targetType: 'route',
            target: '/innovation/demos',
            legacyPaths: ['/innovation/demo-center'],
          },
        ],
      },
      {
        id: 'group-b-research-edu',
        title: 'Research & Education',
        items: [
          {
            id: 'inn-research',
            label: 'AI Research Laboratory',
            description: 'Philippine-language AI, benchmarks, and multi-agent R&D',
            href: '/innovation/research',
            targetType: 'route',
            target: '/innovation/research',
            legacyPaths: ['/innovation/research-lab'],
          },
          {
            id: 'inn-academy',
            label: 'OPHIREUM AI Academy',
            description: 'Five structured learning pathways and completion credentials',
            href: '/innovation/academy',
            targetType: 'route',
            target: '/innovation/academy',
          },
          {
            id: 'inn-publications',
            label: 'Research Publications',
            description: 'Technical briefs, whitepapers, and benchmark reports',
            href: '/innovation/publications',
            targetType: 'route',
            target: '/innovation/publications',
          },
        ],
      },
      {
        id: 'group-c-community-gov',
        title: 'Community & Governance',
        items: [
          {
            id: 'inn-community',
            label: 'Community Development',
            description: 'Digital inclusion, volunteer programs, and regional impact',
            href: '/innovation/community',
            targetType: 'route',
            target: '/innovation/community',
          },
          {
            id: 'inn-responsible-ai',
            label: 'Responsible AI & Cybersecurity',
            description: 'AI risk registry, RA 10173 alignment, and incident oversight',
            href: '/innovation/responsible-ai',
            targetType: 'route',
            target: '/innovation/responsible-ai',
          },
          {
            id: 'inn-impact',
            label: 'Impact Reports',
            description: 'Measured accomplishments vs configurable program targets',
            href: '/innovation/impact',
            targetType: 'route',
            target: '/innovation/impact',
            legacyPaths: ['/innovation/impact-reports'],
          },
        ],
      },
      {
        id: 'group-d-funding-collab',
        title: 'Funding & Collaboration',
        items: [
          {
            id: 'inn-funding',
            label: 'Funding Opportunities',
            description: 'Prospective grant tracks and 16-rule eligibility checker',
            href: '/innovation/funding',
            targetType: 'route',
            target: '/innovation/funding',
          },
          {
            id: 'inn-partnerships',
            label: 'Strategic Partnerships',
            description: 'University, enterprise, and nonprofit collaboration intake',
            href: '/innovation/partnerships',
            targetType: 'route',
            target: '/innovation/partnerships',
          },
          {
            id: 'inn-apply',
            label: 'Program Applications',
            description: 'Apply for business, research, academy, or partner cohorts',
            href: '/innovation/apply',
            targetType: 'route',
            target: '/innovation/apply',
          },
        ],
      },
    ],
  },
  {
    id: 'resources',
    label: 'Resources',
    kind: 'dropdown',
    panelWidthClass: 'w-[296px]',
    items: [
      {
        id: 'res-publications',
        label: 'Research Publications',
        description: 'Applied AI studies and technical architecture briefs',
        href: '/innovation/publications',
        targetType: 'route',
        target: '/innovation/publications',
      },
      {
        id: 'res-case-studies',
        label: 'Case Studies',
        description: 'Documented AI enablement and engineering outcomes',
        href: '/innovation/case-studies',
        targetType: 'route',
        target: '/innovation/case-studies',
      },
      {
        id: 'res-impact',
        label: 'Community Impact Reports',
        description: 'Aggregated social and business impact analytics',
        href: '/innovation/impact',
        targetType: 'route',
        target: '/innovation/impact',
      },
      {
        id: 'res-events',
        label: 'Workshops & Events',
        description: 'Upcoming AI trainings, labs, and community sessions',
        href: '/innovation/events',
        targetType: 'route',
        target: '/innovation/events',
      },
      {
        id: 'res-demos',
        label: 'AI Demonstration Center',
        description: 'Try governed diagnostic and workflow demonstrations',
        href: '/innovation/demos',
        targetType: 'route',
        target: '/innovation/demos',
      },
    ],
  },
  {
    id: 'contact',
    label: 'Contact',
    kind: 'link',
    href: '#contact',
    targetType: 'section',
    target: 'contact',
  },
];

/**
 * AI Innovation Network Navigation (https://ophireummultimedia.com/innovation)
 * Replaces the overcrowded dual-row horizontal scrolling strip with 5 structured primary entries.
 */
export const INNOVATION_WEBSITE_NAV: PrimaryNavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    kind: 'link',
    href: '/innovation',
    targetType: 'route',
    target: '/innovation',
  },
  {
    id: 'programs',
    label: 'Programs',
    kind: 'dropdown',
    panelWidthClass: 'w-[356px]',
    items: [
      {
        id: 'prog-business-ai',
        label: 'AI Business Enablement',
        description: 'Readiness diagnostics, implementation plans, and consultations',
        href: '/innovation/business-ai',
        targetType: 'route',
        target: '/innovation/business-ai',
        legacyPaths: ['/innovation/business-enablement'],
      },
      {
        id: 'prog-research',
        label: 'AI Research Laboratory',
        description: '10 research tracks, experiments, datasets, and IP records',
        href: '/innovation/research',
        targetType: 'route',
        target: '/innovation/research',
        legacyPaths: ['/innovation/research-lab'],
      },
      {
        id: 'prog-academy',
        label: 'OPHIREUM AI Academy',
        description: 'Five learning pathways, courses, and verifiable certificates',
        href: '/innovation/academy',
        targetType: 'route',
        target: '/innovation/academy',
      },
      {
        id: 'prog-workforce',
        label: 'AI Workforce Innovation',
        description: '18 specialized innovation agents with maker-checker controls',
        href: '/innovation/workforce',
        targetType: 'route',
        target: '/innovation/workforce',
      },
      {
        id: 'prog-community',
        label: 'Community Development',
        description: 'Regional digital literacy, volunteers, and nonprofit projects',
        href: '/innovation/community',
        targetType: 'route',
        target: '/innovation/community',
      },
      {
        id: 'prog-responsible-ai',
        label: 'Responsible AI & Security',
        description: 'AI risk registry, RA 10173 alignment, and incident oversight',
        href: '/innovation/responsible-ai',
        targetType: 'route',
        target: '/innovation/responsible-ai',
      },
    ],
  },
  {
    id: 'research-resources',
    label: 'Research & Resources',
    kind: 'dropdown',
    panelWidthClass: 'w-[300px]',
    items: [
      {
        id: 'rr-publications',
        label: 'Research Publications',
        description: 'Published technical papers, evaluations, and whitepapers',
        href: '/innovation/publications',
        targetType: 'route',
        target: '/innovation/publications',
      },
      {
        id: 'rr-case-studies',
        label: 'Case Studies',
        description: 'Real-world enterprise and community implementation studies',
        href: '/innovation/case-studies',
        targetType: 'route',
        target: '/innovation/case-studies',
      },
      {
        id: 'rr-impact',
        label: 'Impact Reports',
        description: 'Measured KPIs separated from annual masterplan targets',
        href: '/innovation/impact',
        targetType: 'route',
        target: '/innovation/impact',
        legacyPaths: ['/innovation/impact-reports'],
      },
    ],
  },
  {
    id: 'funding-partnerships',
    label: 'Funding & Partnerships',
    kind: 'dropdown',
    panelWidthClass: 'w-[312px]',
    items: [
      {
        id: 'fp-funding',
        label: 'Funding Opportunities',
        description: 'Prospective grant tracks and 16-rule eligibility assessment',
        href: '/innovation/funding',
        targetType: 'route',
        target: '/innovation/funding',
      },
      {
        id: 'fp-partnerships',
        label: 'Strategic Partnerships',
        description: 'Academic consortia, enterprise alliances, and NGO partners',
        href: '/innovation/partnerships',
        targetType: 'route',
        target: '/innovation/partnerships',
      },
      {
        id: 'fp-apply',
        label: 'Program Applications',
        description: 'Unified application portal across all six innovation divisions',
        href: '/innovation/apply',
        targetType: 'route',
        target: '/innovation/apply',
      },
    ],
  },
  {
    id: 'events-demos',
    label: 'Events & Demos',
    kind: 'dropdown',
    panelWidthClass: 'w-[296px]',
    items: [
      {
        id: 'ed-events',
        label: 'Workshops & Events',
        description: 'Hands-on workshops with automatic capacity waitlisting',
        href: '/innovation/events',
        targetType: 'route',
        target: '/innovation/events',
        legacyPaths: ['/innovation/workshops'],
      },
      {
        id: 'ed-demos',
        label: 'AI Demonstration Center',
        description: 'Interactive AI demonstrations and readiness sandbox',
        href: '/innovation/demos',
        targetType: 'route',
        target: '/innovation/demos',
        legacyPaths: ['/innovation/demo-center'],
      },
    ],
  },
];

export function isDestinationActive(
  dest: NavigationDestination,
  state: { activeSection?: string; currentPath?: string }
): boolean {
  if (dest.targetType === 'section') {
    return Boolean(state.activeSection && state.activeSection === dest.target);
  }
  if (!state.currentPath) return false;
  const normalizedCurrent = normalizeInnovationPath(state.currentPath);
  const normalizedTarget = normalizeInnovationPath(dest.target);
  return normalizedCurrent === normalizedTarget;
}

export function isPrimaryNavItemActive(
  item: PrimaryNavItem,
  state: { activeSection?: string; currentPath?: string }
): boolean {
  if (item.kind === 'link') {
    if (item.targetType === 'section') {
      return Boolean(state.activeSection && state.activeSection === item.target);
    }
    if (item.targetType === 'route' && item.target && state.currentPath) {
      return normalizeInnovationPath(state.currentPath) === normalizeInnovationPath(item.target);
    }
    return false;
  }

  if (item.overviewDestination && isDestinationActive(item.overviewDestination, state)) {
    return true;
  }
  if (item.items && item.items.some((child) => isDestinationActive(child, state))) {
    return true;
  }
  if (item.groups && item.groups.some((group) => group.items.some((child) => isDestinationActive(child, state)))) {
    return true;
  }
  return false;
}
