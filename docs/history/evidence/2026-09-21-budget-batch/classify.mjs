import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { classifyLive, createClaudeInvoker } from '../../../../packages/fix-agent/dist/index.js';

const key = process.argv[2];
const root = new URL(`./${key}/`, import.meta.url);
const ticket = JSON.parse(await readFile(new URL('ticket.json', root), 'utf8'));
const configs = {
  'MOS-1911': { key: 'pattern:navigation-landmark-name', params: { navigation: 'nav', name: 'Form sections' } },
  'MOS-1904': { key: 'pattern:declared-decorative-icon-hidden', params: { icon: '.MuiCheckbox-root > input + span', control: 'input[type="checkbox"]', name: 'Example' } },
};
const config = configs[key];
const evidence = await readFile(new URL('selector-observation.txt', root), 'utf8');
const facts = {
  ticketKey: key, candidateKey: config.key,
  params: Object.entries(config.params).map(([name, value]) => ({ name, value, kind: name === 'name' ? 'text' : 'selector' })),
  provenance: { source: join(root.pathname, 'selector-observation.txt'), probe: 'Live pristine Storybook DOM and AX observation; expected accessible name comes from the ticket/Form contract or visible checkbox label.', observedAt: new Date().toISOString(), evidenceSha256: createHash('sha256').update(evidence).digest('hex') },
};
await writeFile(new URL('parameter-facts.json', root), JSON.stringify(facts, null, 2));
const result = await classifyLive({ ticketKey: key, ticketText: `${ticket.title}\n\n${ticket.body}`, parameterFacts: { raw: JSON.stringify(facts) } }, {
  invoke: createClaudeInvoker({ model: 'claude-haiku-4-5', maxBudgetUsd: 0.15 }), binary: 'claude', timeoutMs: 120000,
});
await writeFile(new URL('classify.json', root), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
