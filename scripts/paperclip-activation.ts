import { buildPaperclipRosterPlan, verifyPaperclipRoster } from '../src/server/ai/paperclipCommissioning';
import { PaperclipClient, readPaperclipConfig } from '../src/server/ai/paperclipClient';

async function main() {
  const action = process.argv[2];
  if (action === 'plan') {
    console.log(JSON.stringify({ mode: 'draft_only', company: 'Ophireum Multimedia Production', employees: buildPaperclipRosterPlan() }, null, 2));
    return;
  }
  if (action !== 'verify') {
    console.error('Usage: node --import tsx scripts/paperclip-activation.ts plan|verify');
    process.exitCode = 2;
    return;
  }
  if (process.env.PAPERCLIP_TASK_WRITES_ENABLED === 'true') {
    console.error('Disable Paperclip task writes before commissioning verification.');
    process.exitCode = 2;
    return;
  }
  const config = readPaperclipConfig(process.env);
  if (!config) {
    console.error('Paperclip configuration is disabled or invalid. Use secure backend variables; never include credentials on the command line.');
    process.exitCode = 2;
    return;
  }
  const directory = await new PaperclipClient(config).directory();
  const result = verifyPaperclipRoster(directory, config.agentIds);
  console.log(JSON.stringify(result, null, 2));
  if (!result.allMappingsVerified) process.exitCode = 1;
}
void main().catch(() => {
  console.error('Paperclip commissioning failed: company/employee API could not be verified.');
  process.exitCode = 1;
});
