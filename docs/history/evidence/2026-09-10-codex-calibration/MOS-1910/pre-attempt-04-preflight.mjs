import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const { buildClassificationRequest, CLASSIFIER_PROMPT, CATALOGUE, parseParameterFacts } =
  await import('../../../../../packages/inference/dist/index.js');

const root = new URL('.', import.meta.url);
const ticketPath = new URL('./classify-ticket.txt', root);
const factsPath = new URL('./parameter-facts-keyboard-invalid-email.json', root);
const buildLogPath = new URL('./dependency-closure-build-attempt04-final.log', root);
const sourceCataloguePath = new URL('../../../../../packages/inference/src/catalogue.ts', import.meta.url);
const distCataloguePath = new URL('../../../../../packages/inference/dist/catalogue.js', import.meta.url);
const distFactsPath = new URL('../../../../../packages/inference/dist/parameter-facts.js', import.meta.url);
const ticketText = await readFile(ticketPath, 'utf8');
const factsRaw = await readFile(factsPath, 'utf8');
const buildLog = await readFile(buildLogPath, 'utf8');
const sourceCatalogue = await readFile(sourceCataloguePath, 'utf8');
const distCatalogue = await readFile(distCataloguePath, 'utf8');
const distFacts = await readFile(distFactsPath, 'utf8');
const factsSha256 = createHash('sha256').update(factsRaw, 'utf8').digest('hex');
const parsed = parseParameterFacts(factsRaw, 'MOS-1910');
if (!parsed.ok) {
  console.error(parsed.reason);
  process.exit(1);
}
const request = buildClassificationRequest(ticketText, parsed.facts);
const promptKey = 'pattern:failed-submit-focuses-first-error';
const inferenceModule = new URL('../../../../../packages/inference/dist/index.js', import.meta.url).pathname;
const output = {
  generatedAt: new Date().toISOString(),
  modelCall: false,
  ticketKey: parsed.facts.ticketKey,
  ticketSha256: createHash('sha256').update(ticketText, 'utf8').digest('hex'),
  factsSha256,
  candidateKey: parsed.facts.candidateKey,
  params: parsed.facts.params,
  provenance: parsed.facts.provenance,
  inferenceModule,
  buildLogSha256: createHash('sha256').update(buildLog, 'utf8').digest('hex'),
  sourceCatalogueSha256: createHash('sha256').update(sourceCatalogue, 'utf8').digest('hex'),
  distCatalogueSha256: createHash('sha256').update(distCatalogue, 'utf8').digest('hex'),
  distParameterFactsSha256: createHash('sha256').update(distFacts, 'utf8').digest('hex'),
  promptSha256: createHash('sha256').update(request, 'utf8').digest('hex'),
  classifierPromptSha256: createHash('sha256').update(CLASSIFIER_PROMPT, 'utf8').digest('hex'),
  classifierKeyCount: CATALOGUE.length,
  classifierPromptKeyIndex: CLASSIFIER_PROMPT.indexOf(promptKey),
  requestKeyIndex: request.indexOf(promptKey),
  callerFactsMarkerIndex: request.indexOf('<<<CALLER_PARAMETER_FACTS'),
  factsDigestPresent: request.includes(factsSha256),
  provenanceEvidenceDigestPresent: request.includes(parsed.facts.provenance.evidenceSha256 ?? ''),
  factsValuesPresent: parsed.facts.params.every(({ value }) => request.includes(JSON.stringify(value))),
};
process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
