import React from 'react';
import { PortalRouterProvider, usePortalRouter } from '../portal/PortalRouter';
import {
  AiAcademyPage,
  BusinessEnablementPage,
  CommunityCenterPage,
  InnovationOverviewPage,
  ResearchLabPage,
  ResponsibleAiPage,
  WorkforceCenterPage,
} from './pages/OverviewAndCentersPages';
import {
  AiDemoCenterPage,
  CaseStudiesPage,
  CommunityImpactReportsPage,
  FundingOpportunitiesPage,
  ProgramApplicationsPage,
  ResearchPublicationsPage,
  StrategicPartnershipsPage,
  WorkshopsEventsPage,
} from './pages/FundingAndProgramsPages';

const InnovationRouteSwitch: React.FC = () => {
  const { path } = usePortalRouter();
  const normalized = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;

  switch (normalized) {
    case '/innovation':
      return <InnovationOverviewPage />;
    // Canonical 2.0 routes + 1.0 backward-compatible aliases
    case '/innovation/business-ai':
    case '/innovation/business-enablement':
      return <BusinessEnablementPage />;
    case '/innovation/research':
    case '/innovation/research-lab':
      return <ResearchLabPage />;
    case '/innovation/academy':
      return <AiAcademyPage />;
    case '/innovation/workforce':
      return <WorkforceCenterPage />;
    case '/innovation/community':
      return <CommunityCenterPage />;
    case '/innovation/responsible-ai':
      return <ResponsibleAiPage />;
    case '/innovation/funding':
      return <FundingOpportunitiesPage />;
    case '/innovation/partnerships':
      return <StrategicPartnershipsPage />;
    case '/innovation/publications':
      return <ResearchPublicationsPage />;
    case '/innovation/case-studies':
      return <CaseStudiesPage />;
    case '/innovation/impact':
    case '/innovation/impact-reports':
      return <CommunityImpactReportsPage />;
    case '/innovation/apply':
      return <ProgramApplicationsPage />;
    case '/innovation/events':
    case '/innovation/workshops':
      return <WorkshopsEventsPage />;
    case '/innovation/demos':
    case '/innovation/demo-center':
      return <AiDemoCenterPage />;
    default:
      return <InnovationOverviewPage />;
  }
};

export const InnovationNetworkApp: React.FC = () => {
  return (
    <PortalRouterProvider>
      <InnovationRouteSwitch />
    </PortalRouterProvider>
  );
};

export default InnovationNetworkApp;
