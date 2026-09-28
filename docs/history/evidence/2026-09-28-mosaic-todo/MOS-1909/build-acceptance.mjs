import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const read = name => JSON.parse(readFileSync(resolve(dir, name), 'utf8'));
const list = read('spec.json');
const grid = read('grid-name-spec.json');
const initial = read('scope-initial-spec.json');
const bulk = read('scope-bulk-spec.json');
const classification = read('classify-result.json');
const [names, scope] = classification.prediction.requirements;
if (names.covered !== true || scope.covered !== false) throw new Error('classifier result changed');

const scenarios = [
  { id: 'list-names', caller: 'DataView list', initialState: 'list with unchecked rows', setup: ['wait for loaded rows'], actions: ['inspect selection input names'], expectedResult: 'select-all and every list row selection input has a nonempty name', verificationMethod: 'browser', evidenceIdentity: list.specId, assertionIds: ['hasAccessibleName'] },
  { id: 'grid-names', caller: 'DataView grid', initialState: 'grid with unchecked rows', setup: ['displayList=false; wait for loaded grid rows'], actions: ['inspect selection input names'], expectedResult: 'select-all and every grid row selection input has a nonempty name', verificationMethod: 'browser', evidenceIdentity: grid.specId, assertionIds: ['hasAccessibleName'] },
  { id: 'list-header-scope', caller: 'DataView list', initialState: 'list with no selected rows', setup: ['wait for loaded rows'], actions: ['inspect all rendered list column headers'], expectedResult: 'all eight measured headers have exact scope=col', verificationMethod: 'browser', evidenceIdentity: initial.specId, assertionIds: ['column-header-scope'] },
  { id: 'bulk-header-scope', caller: 'DataView list', initialState: 'list after first row selected', setup: ['wait for first row; select it'], actions: ['inspect all rendered bulk-state headers'], expectedResult: 'all three measured bulk-state headers have exact scope=col', verificationMethod: 'browser', evidenceIdentity: bulk.specId, assertionIds: ['column-header-scope'] },
];
const manifest = {
  version: 1,
  ticketKey: 'MOS-1909',
  requirements: [
    { id: 'selection-names', source: 'ticket', quote: names.quote, assertionIds: ['hasAccessibleName'], scenarioIds: ['list-names', 'grid-names'] },
    { id: 'header-scope', source: 'ticket', quote: scope.quote, assertionIds: ['column-header-scope'], scenarioIds: ['list-header-scope', 'bulk-header-scope'] },
  ],
  scenarios,
  affectedCallers: ['DataView list', 'DataView grid'],
  coverageGaps: ['Native NVDA/JAWS/VoiceOver speech not observed', 'External Apex consumer and version uptake not verified'],
  requiredProjectChecks: ['test'],
};
const accepted = {
  key: classification.prediction.key,
  target: list.target.selector,
  asserts: 'All rendered DataView selection inputs have accessible names; list headers have exact scope=col.',
  // Preserve the classifier answer. Supplemental host scenarios measure the
  // uncovered header obligation; they do not rewrite the model's classification.
  requirements: classification.prediction.requirements,
  acceptanceManifest: manifest,
  acceptanceScenarios: [
    { scenarioId: 'list-names', spec: list },
    { scenarioId: 'grid-names', spec: grid },
    { scenarioId: 'list-header-scope', spec: initial },
    { scenarioId: 'bulk-header-scope', spec: bulk },
  ],
};
writeFileSync(resolve(dir, 'accepted-drive-02.json'), `${JSON.stringify(accepted, null, 2)}\n`);
