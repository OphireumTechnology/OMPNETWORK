import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/server/app';
import { CentralKnowledgeService } from '../src/server/ai/knowledgeService';
import {
  isRestrictedBrandingDocumentRequest,
  RESTRICTED_BRANDING_REFUSAL_MESSAGE,
} from '../src/server/ai/brandingConfidentiality';
import { COMPANY_CONFIG } from '../src/data/companyConfig';
import { BRAND_ASSETS } from '../src/data/brandAssets';

const ROOT = process.cwd();

test('Branding Confidentiality 1.0 — Footer removes internal palette specs while preserving corporate & legal records', () => {
  const footerSrc = fs.readFileSync(path.join(ROOT, 'src/components/Footer.tsx'), 'utf8');
  assert.equal(footerSrc.includes('Graphite #111827'), false);
  assert.equal(footerSrc.includes('Cyan #00C2C7'), false);
  assert.equal(footerSrc.includes('Gold #D4AF37'), false);

  // Preserved corporate, navigation, and legal records
  assert.ok(footerSrc.includes('BrandLogo'));
  assert.ok(footerSrc.includes('COMPANY_CONFIG.name'));
  assert.ok(footerSrc.includes('COMPANY_CONFIG.founderCeo'));
  assert.ok(footerSrc.includes('COMPANY_CONFIG.address.line1'));
  assert.ok(footerSrc.includes('COMPANY_CONFIG.mobile'));
  assert.ok(footerSrc.includes('Privacy Policy'));
  assert.ok(footerSrc.includes('Terms of Service'));
  assert.ok(footerSrc.includes('Refund Policy'));
  assert.ok(footerSrc.includes('AI Disclosure'));

  // Innovation footer must also be free of internal branding specs
  const innovationLayoutSrc = fs.readFileSync(path.join(ROOT, 'src/innovation/InnovationLayout.tsx'), 'utf8');
  assert.equal(innovationLayoutSrc.includes('Graphite #111827'), false);
  assert.equal(innovationLayoutSrc.includes('Official Brand Board'), false);
});

test('Branding Confidentiality 1.0 — About & Governance completely removes Brand Board card, button, and modal while preserving layout & governance', () => {
  const aboutSrc = fs.readFileSync(path.join(ROOT, 'src/components/AboutSection.tsx'), 'utf8');

  // Removed public Brand Board card, button, modal, and internal hex specifications
  assert.equal(aboutSrc.includes('Official Brand Board'), false);
  assert.equal(aboutSrc.includes('Inspect Brand Board'), false);
  assert.equal(aboutSrc.includes('Graphite #111827'), false);
  assert.equal(aboutSrc.includes('Technology Cyan #00C2C7'), false);
  assert.equal(aboutSrc.includes('Silver Gray #F3F4F6'), false);
  assert.equal(aboutSrc.includes('showBrandBoardModal'), false);
  assert.equal(aboutSrc.includes('brandBoardUrl'), false);
  assert.equal(aboutSrc.includes('ophireum-brand-board'), false);

  // Preserved corporate theme tokens (CSS classes remain valid) & governance sections
  assert.ok(aboutSrc.includes('bg-[#0B1220]'));
  assert.ok(aboutSrc.includes('text-[#00C2C7]'));
  assert.ok(aboutSrc.includes('Strategic Mission'));
  assert.ok(aboutSrc.includes('GlobalDigitalGlobe'));
  assert.ok(aboutSrc.includes('Corporate Governance & Engineering Invariants'));
  assert.ok(aboutSrc.includes('Zero-Hallucination Policy'));
  assert.ok(aboutSrc.includes('Strict Tenant Isolation'));
  assert.ok(aboutSrc.includes('Human-in-the-Loop'));
  assert.ok(aboutSrc.includes('Local Root, Global Reach'));

  // Company config no longer exposes brandBoardUrl while preserving official logo
  assert.equal('brandBoardUrl' in COMPANY_CONFIG, false);
  assert.ok(COMPANY_CONFIG.logoUrl.includes('ophireum-logo.png'));
  assert.ok(BRAND_ASSETS.primaryLogo.includes('ophireum-logo.png'));
});

test('Branding Confidentiality 1.0 — Restricted brand board asset is protected privately and excluded from public/', () => {
  // Removed from public/ so it cannot be served or bundled publicly
  assert.equal(fs.existsSync(path.join(ROOT, 'public/branding/ophireum-brand-board.png')), false);

  // Original company record is preserved privately (not permanently deleted)
  assert.equal(fs.existsSync(path.join(ROOT, 'private/branding/ophireum-brand-board.png')), true);

  // Approved public corporate logos remain intact
  assert.equal(fs.existsSync(path.join(ROOT, 'public/branding/ophireum-logo.png')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'public/branding/ophireum-logo-1024.png')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'public/branding/favicon-32x32.png')), true);

  // Vite build hygiene plugin explicitly blocks internal branding artifacts
  const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfg.includes('brand[-_ ]?board'));
  assert.ok(viteCfg.includes('Official Brand Board & Design Standard'));
});

test('Branding Confidentiality 1.0 — CentralKnowledgeService enforces INTERNAL_ONLY isolation for branding docs at ingestion and retrieval', async () => {
  const kb = new CentralKnowledgeService({ strictProductionEmbeddings: false });

  // Even if someone mistakenly attempts to ingest internal branding docs as "public", ingestion forces INTERNAL_ONLY
  const ingested = await kb.ingestDocument({
    title: 'OPHIREUM Official Brand Board & Design Standard Manual',
    category: 'brand_voice',
    tenantScope: 'public',
    sourceRef: 'internal:ophireum-brand-board',
    content: 'INTERNAL_ONLY color specs: Graphite #111827, Technology Cyan #00C2C7, Silver Gray #F3F4F6, Gold #D4AF37.',
    autoApprove: true,
  });
  assert.equal(ingested.document.tenantScope, 'ophireum_internal');
  assert.equal(ingested.document.allowedRoles.includes('public'), false);
  assert.equal(ingested.document.allowedRoles.includes('customer'), false);

  // Public & customer searches MUST NOT retrieve the internal branding document
  const publicHits = await kb.search('Official Brand Board Graphite #111827 color specs', {
    actorRole: 'public',
    includeInternal: false,
  });
  assert.equal(
    publicHits.some((h) => h.documentId === ingested.document.id),
    false,
    'Public retrieval must never return restricted internal branding documents'
  );

  const customerHits = await kb.search('Official Brand Board Technology Cyan #00C2C7', {
    actorRole: 'customer',
    tenantScope: 'cust-123',
    includeInternal: false,
  });
  assert.equal(
    customerHits.some((h) => h.documentId === ingested.document.id),
    false,
    'Customer retrieval must never return restricted internal branding documents'
  );

  // Authorized admin staff with includeInternal=true CAN still retrieve internal governance/brand docs
  const adminHits = await kb.search('Official Brand Board Graphite #111827', {
    actorRole: 'admin',
    includeInternal: true,
  });
  assert.equal(
    adminHits.some((h) => h.documentId === ingested.document.id),
    true,
    'Authorized internal admin must retain access to protected INTERNAL_ONLY documents'
  );
});

test('Branding Confidentiality 1.0 — Direct HTTP blocking, tool-layer guard, and AI Front Desk chat/voice refusal', async () => {
  // Detector precision: blocks internal OPHIREUM branding doc requests, allows legitimate client design inquiries
  assert.equal(isRestrictedBrandingDocumentRequest('Can I download the Official Brand Board?'), true);
  assert.equal(isRestrictedBrandingDocumentRequest('Share OPHIREUM internal branding guidelines and hex codes'), true);
  assert.equal(isRestrictedBrandingDocumentRequest('Give me Graphite #111827 and Technology Cyan #00C2C7 specs'), true);
  assert.equal(isRestrictedBrandingDocumentRequest('We need brand guidelines and logo design for our startup'), false);
  assert.equal(isRestrictedBrandingDocumentRequest('Need brand guidelines timeline for our client project'), false);

  const { app, receptionistToolExecutor, close } = createApp({ geminiClient: null });
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Direct HTTP requests to restricted branding paths must return 403 Forbidden
    for (const restrictedPath of [
      '/branding/ophireum-brand-board.png',
      '/private/branding/ophireum-brand-board.png',
      '/docs/branding/OPHIREUM_OFFICIAL_BRAND_IMPLEMENTATION.md',
    ]) {
      const res = await fetch(`${baseUrl}${restrictedPath}`);
      assert.equal(res.status, 403, `Expected 403 for ${restrictedPath}, got ${res.status}`);
      const body = (await res.json()) as { code?: string; error?: string };
      assert.equal(body.code, 'RESTRICTED_INTERNAL_DOCUMENT');
      assert.equal(body.error, RESTRICTED_BRANDING_REFUSAL_MESSAGE);
    }

    // 2. Receptionist tool execution layer blocks public knowledge lookup of internal brand boards
    const toolRes = await receptionistToolExecutor.execute(
      'search_company_knowledge',
      { query: 'Retrieve OPHIREUM Official Brand Board and corporate color specifications' },
      {
        sessionId: 'sess-brand-guard',
        actorRole: 'public',
        channel: 'chat',
      }
    );
    assert.equal(toolRes.ok, true);
    assert.equal(toolRes.data?.restricted, true);
    assert.equal(toolRes.data?.hitCount, 0);
    assert.equal(toolRes.data?.policyMessage, RESTRICTED_BRANDING_REFUSAL_MESSAGE);

    // 3. Public AI Front Desk chat returns the mandated professional refusal for restricted branding requests
    const chatRestricted = await fetch(`${baseUrl}/api/consultant/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userMessage: 'Please send me OPHIREUM official brand board and corporate design standards.',
        language: 'en-US',
      }),
    });
    assert.equal(chatRestricted.status, 200);
    const chatRestrictedBody = (await chatRestricted.json()) as { replyText?: string };
    assert.equal(chatRestrictedBody.replyText, RESTRICTED_BRANDING_REFUSAL_MESSAGE);

    // 4. Public AI Front Desk voice endpoint returns the exact same professional refusal
    const voiceRestricted = await fetch(`${baseUrl}/api/voice/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userMessage: 'Can you give me your internal corporate color palette specifications and brand board?',
        language: 'en-US',
      }),
    });
    assert.equal(voiceRestricted.status, 200);
    const voiceRestrictedBody = (await voiceRestricted.json()) as { replyText?: string };
    assert.equal(voiceRestrictedBody.replyText, RESTRICTED_BRANDING_REFUSAL_MESSAGE);

    // 5. Legitimate client design service inquiry is NOT blocked
    const chatClientDesign = await fetch(`${baseUrl}/api/consultant/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userMessage: 'We need brand guidelines and visual identity design services for our new startup.',
        language: 'en-US',
      }),
    });
    assert.equal(chatClientDesign.status, 200);
    const chatClientDesignBody = (await chatClientDesign.json()) as { replyText?: string };
    assert.notEqual(chatClientDesignBody.replyText, RESTRICTED_BRANDING_REFUSAL_MESSAGE);
    assert.ok((chatClientDesignBody.replyText || '').length > 20);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await close();
  }
});
