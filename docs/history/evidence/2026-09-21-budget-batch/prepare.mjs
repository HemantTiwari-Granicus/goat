import { readFile, writeFile } from 'node:fs/promises';
import { compileFromKey } from '../../../../packages/gate0/dist/index.js';

const configs = {
  'MOS-1911': { key: 'pattern:navigation-landmark-name', params: { navigation: 'nav', name: 'Form sections' }, story: 'components-form--playground', args: 'showSections:3', target: 'nav', contract: 'Add optional SideNav label prop and forward to the nav accessible name; Form supplies Form sections. Existing consumers without a label must remain compatible. Cover direct SideNav supplied/omitted labels and Form section-nav naming; keep navigation, collapse, modifiers, styles and no-nav configurations unchanged. Do not change the story just to pass. Exact nav name is the narrow oracle; screen-reader announcements and other caller scenarios remain separate.' },
  'MOS-1904': { key: 'pattern:declared-decorative-icon-hidden', params: { icon: '.MuiCheckbox-root > input + span', control: 'input[type="checkbox"]', name: 'Example' }, story: 'components-checkbox--playground', args: '', target: '.MuiCheckbox-root', contract: 'Add aria-hidden=true only to StyledCheckboxIcon in CheckboxIcon.tsx. Preserve the native input and its ancestors in the accessibility tree. Cover unchecked, checked, indeterminate and disabled states; label click and Space toggling must remain intact. Preserve existing CRLF line endings. The icon is explicitly declared decorative in the ticket; do not hide visible labels or change naming behavior (MOS-1906 is separate).' },
  'MOS-1905': { key: 'pattern:dialog-focus-management', params: { within: '.MuiDrawer-paper', dialog: '.MuiDrawer-paper', invoker: '#storybook-root > .App > button' }, story: 'components-drawers--playground', args: '', target: 'body', setup: [{do:'click',selector:'#storybook-root > .App > button'},{do:'waitFor',selector:'.MuiDrawer-paper.open'}], contract: 'Add optional onClose callback; only topmost MUI Drawer invokes it and only for escapeKeyDown. Wire BOTH existing callers (Drawers Playground and FormFieldMatrix) to their existing removeDrawer callback, otherwise the added API is a no-op in the real browser. Preserve optional-callback compatibility and ignore backdrop clicks. Cover nested/topmost exactly-once callbacks, actual removal, focus return, absent callback and reopening. Do not change initial focus or fold in MOS-1908, whose separate draft already exists. Do not add a new story to make the oracle pass.' },
};
for (const [key, config] of Object.entries(configs)) {
  const root = new URL(`./${key}/`, import.meta.url);
  const ticket = JSON.parse(await readFile(new URL('ticket.json', root), 'utf8'));
  for (const [file, port] of [['spec.json', 10021], ['baseline-spec.json', 10061]]) {
    const url = `http://localhost:${port}/iframe.html?id=${config.story}&viewMode=story${config.args ? `&args=${config.args}` : ''}`;
    const input = { key: config.key, params: config.params, ticket, targetSelector: config.target, substrate: { kind: 'component', harnessUrl: url, component: config.story, fixture: config.args || 'default', setup: config.setup ?? [{ do: 'waitFor', selector: config.target }] } };
    const result = compileFromKey(input);
    if (!result.ok) throw new Error(JSON.stringify(result));
    await writeFile(new URL(file, root), JSON.stringify(result.spec, null, 2));
  }
  await writeFile(new URL('accepted.json', root), JSON.stringify({ key: config.key, target: config.target, asserts: config.contract, requirements: [{ quote: ticket.title, covered: false }], derivedFrom: 'operator-reviewed ticket contract and live baseline DOM; not a successful live classifier call' }, null, 2));
  await writeFile(new URL('config.json', root), JSON.stringify(config, null, 2));
}
