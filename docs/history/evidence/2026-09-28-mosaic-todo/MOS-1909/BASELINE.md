# MOS-1909 baseline observations

Target source was clean `d4fc3a766d6f722659847575b7c1d9ae26cb3030` at the time of observation. After `pnpm install --frozen-lockfile` and `pnpm --filter @simpleview/sv-mosaic build:esm`, Storybook 8.6.15 served `http://localhost:10109/iframe.html?id=components-dataview--playground&viewMode=story`. Chromium was opened through an isolated `chrome-devtools-axi` session named `mos1909`.

In list display, the browser accessibility snapshot showed the select-all and repeated row controls as bare `checkbox` with no name. DOM inspection of the DataView table (`table[data-testid="mos:DataView:displayList"]`) found 26 checkbox inputs; the first three had no `aria-label` or `aria-labelledby`. All eight currently rendered DataView `<thead> <th>` elements had `scope: null`, including reorder, selection, actions, and five data headers. The Storybook arg table is a separate, hidden table and was excluded from the DataView scope count.

I used the visible display control to switch to Grid. Its accessibility snapshot again showed bare checkboxes for the select-all and per-row controls. The first four grid checkbox inputs had `aria-label: null`; the grid rendered no DataView table. This observed baseline fails the naming and explicit header-scope contract. Direct source review shows the same missing attributes in the conditional branches that the initial story did not display (bulk-action replacement and disabled states); those branches still require candidate tests and direct browser verification where reachable.

These are browser DOM and accessibility-tree observations. They are not native screen-reader speech observations.
