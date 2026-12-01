# OPHIREUM NETWORK (`OMPNETWORK`) — Canonical 43-Agent AI Workforce Register

**Authoritative Machine-Readable Registry:** `src/shared/canonicalAgentRegistry.ts`  
**Runtime Services:** `src/server/ai/workforceService.ts` (`A00`–`A24`), `src/server/innovation/innovationAgents.ts` (`I01`–`I18`), `src/server/ai/commandCenterService.ts` (Command Center 22.0), `src/server/ai/providerGovernance.ts`  
**Authorized Gemini Models:** `gemini-4-hydrogen` (primary), `gemini-4-neon` (reasoning), `gemini-3.8-live` (bidirectional live audio), `gemini-3.5-transcribe` (STT), `gemini-3.8-flash-lite-tts` (TTS), `gemini-embedding-2` (768-dim RAG embeddings)  
**Canonical Execution States:** `QUEUED` | `RUNNING` | `WAITING_FOR_APPROVAL` | `APPROVED` | `SUCCEEDED` | `FAILED` | `RETRY_SCHEDULED` | `CANCELLED` | `BLOCKED_EXTERNAL_DEPENDENCY` | `DEGRADED_FALLBACK`

---

## 1. Enterprise Operations AI Agents (`A00`–`A24` — 25 Agents)

| Code | Canonical Agent Name | Department | Risk Tier | Human Approval Gate |
|---|---|---|---|---|
| `A00` | Master Orchestrator & Governance Supervisor | Executive Governance & Orchestration | Medium | No |
| `A01` | AI Front Desk & Voice Receptionist | Front Desk & Client Intake | Low | No |
| `A02` | Lead Qualification & Routing Agent | Commercial Sales & CRM | Low | No |
| `A03` | Proposal & Custom Package Architect | Commercial Sales & Proposals | **High** | **Yes (HITL Required)** |
| `A04` | Client Onboarding Coordinator | Client Delivery Operations | Low | No |
| `A05` | Project Milestone & Delivery Tracker | Client Delivery Operations | Low | No |
| `A06` | Revision & Quality Assurance Reviewer | Quality Assurance & Operations | Medium | No |
| `A07` | Client Support & Escalation Specialist | Client Support & Escalations | Low | No |
| `A08` | Billing, Invoice & Payment Reconciliation Agent | Finance & Billing Operations | **High** | **Yes (HITL Required)** |
| `A09` | Refund & Dispute Policy Analyst | Finance & Risk Operations | **High** | **Yes (HITL Required)** |
| `A10` | Subscription & Credit Economy Optimizer | Revenue & Retention Operations | Medium | No |
| `A11` | Creative Direction & Scriptwriter | Multimedia Creative Studio | Low | No |
| `A12` | Brand Identity & Visual System Advisor | Brand & Visual Design | Low | No |
| `A13` | Digital Product & Asset Packaging Agent | Creative Fulfillment & Packaging | Medium | **Yes (HITL Required)** |
| `A14` | SEO & Growth Content Strategist | Growth & Digital Marketing | Medium | **Yes (HITL Required)** |
| `A15` | Social Media & Campaign Planner | Growth & Digital Marketing | Medium | **Yes (HITL Required)** |
| `A16` | Email Lifecycle & CRM Automation Drafter | CRM & Lifecycle Marketing | Medium | **Yes (HITL Required)** |
| `A17` | Knowledge Base Curator & RAG Auditor | Knowledge & Memory Governance | Medium | **Yes (HITL Required)** |
| `A18` | Legal, Privacy & Philippine RA 10173 Compliance Reviewer | Legal & Privacy Compliance | **Critical** | **Yes (HITL Required)** |
| `A19` | Cybersecurity & Fraud Monitoring Analyst | Cybersecurity & Trust | **Critical** | **Yes (HITL Required)** |
| `A20` | Executive Business Intelligence & Forecasting Agent | Executive Analytics & BI | Low | No |
| `A21` | Catalog Pricing & Margin Strategist | Commercial Finance & Pricing | **High** | **Yes (HITL Required)** |
| `A22` | Vendor, Partner & Talent Coordinator | Partner & Vendor Operations | Low | No |
| `A23` | Platform Reliability & Incident Response Agent | Site Reliability & DevOps | **Critical** | **Yes (HITL Required)** |
| `A24` | Enterprise Transformation & AI Architecture Advisor | Enterprise Engineering & Architecture | Medium | No |

---

## 2. Innovation Network AI Agents (`I01`–`I18` — 18 Agents)

| Code | Alias | Canonical Agent Name | Center / Department | Risk Tier | Human Approval Gate |
|---|---|---|---|---|---|
| `I01` | `INN-A01` | Funding Intelligence Scout | Funding & Partnerships Command Center | Low | No |
| `I02` | `INN-A02` | Eligibility Assessment Analyst | Funding & Partnerships Command Center | Low | No |
| `I03` | `INN-A03` | Grant Proposal Architect | Funding & Partnerships Command Center | **High** | **Yes (HITL Required)** |
| `I04` | `INN-A04` | Research Literature Assistant | AI Research & Innovation Laboratory | Low | No |
| `I05` | `INN-A05` | Research Benchmark Evaluator | AI Research & Innovation Laboratory | Low | No |
| `I06` | `INN-A06` | Business AI Readiness Assessor | AI Business Enablement Center | Low | No |
| `I07` | `INN-A07` | AI Solutions Consultant | AI Business Enablement Center | Low | No |
| `I08` | `INN-A08` | Academy Tutor | OPHIREUM AI Academy | Low | No |
| `I09` | `INN-A09` | Learning Assessment Evaluator | OPHIREUM AI Academy | Medium | No |
| `I10` | `INN-A10` | Strategic Partnerships Advisor | Funding & Partnerships Command Center | **High** | **Yes (HITL Required)** |
| `I11` | `INN-A11` | Community Program Planner | Community & Digital Literacy Center | Low | No |
| `I12` | `INN-A12` | Impact Evaluator | Community & Digital Literacy Center | Medium | No |
| `I13` | `INN-A13` | Grant Budget & Financial Analyst | Funding & Partnerships Command Center | **High** | **Yes (HITL Required)** |
| `I14` | `INN-A14` | Regulatory & Funding Compliance Reviewer | Responsible AI & Governance Center | **High** | **Yes (HITL Required)** |
| `I15` | `INN-A15` | Responsible AI Risk Auditor | Responsible AI & Governance Center | **Critical** | **Yes (HITL Required)** |
| `I16` | `INN-A16` | Intelligent Document Analyst | AI Research & Innovation Laboratory | Medium | No |
| `I17` | `INN-A17` | Executive Innovation Reporting Agent | Executive Innovation Operations | Low | No |
| `I18` | `INN-A18` | Multi-Program Coordination Orchestrator | Executive Innovation Operations | Medium | No |

---

## 3. Legacy Register Compatibility Reconciliation (`DEF-055`)

Earlier pre-Commissioning 21.0 documentation drifted from executable runtime codes. The runtime agent IDs (`A00`–`A24`, `I01`–`I18`) remain preserved and authoritative; legacy doc names are tracked in `src/shared/canonicalAgentRegistry.ts` (`listLegacyCompatibilityAliases()`) and verified automatically by `tests/master-commissioning-21-22.test.ts` (zero drift enforced).

## 4. Command Center 22.0 Governance Controls
- **Unified AI Governance**: All provider paths (Workforce, Innovation, Consultant, Live Voice, Voice Transcribe, Voice TTS, Studio, and Knowledge Embeddings) reserve tokens/cost/concurrency atomically through PostgreSQL advisory lock `7567010`.
- **DAG Multi-Agent Orchestration**: 10 prebuilt business workflows (`WF-01`–`WF-10`) + custom DAG validation with cycle rejection, SHA-256 `actionHash` approval gates, maker-checker self-approval blocking (`403`), and restart recovery via Migration `012`.
- **Durable Scheduler**: Multi-replica duplicate-prevention via PostgreSQL advisory lock `7567012` + `ai_schedule_run_history` uniqueness constraints.
- **Tenant Isolation**: Client AI Workspaces enforce strict tenant-scope isolation (`403`) and are gated behind `CLIENT_AI_WORKSPACES_ENABLED=false` by default.
