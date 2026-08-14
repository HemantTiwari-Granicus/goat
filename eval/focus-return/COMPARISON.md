# Focus-return gap re-measure comparison

Branch: fix/focus-return-gap
Standing baselines untouched: true

## Calibration

False-PASS: 0/106 → 0/106
Correctly FAILed: 92 → 92
Changed rows: 0

No calibration verdicts moved.

## Phase 2

Before: {"SOLVED":7,"FIX-REFUSED":1,"REFUSED":2}
After:  {"SOLVED":7,"FIX-REFUSED":1,"REFUSED":2}

| key | compileKey | before | after | cause |
|---|---|---|---|---|
| DMSMVR-4569 | act:97a4e1 | SOLVED | SOLVED | unchanged |
| DMSMVR-4913 | act:97a4e1 | SOLVED | SOLVED | unchanged |
| DMSMVR-4209 | pattern:generic-wrapper-has-no-aria-label | SOLVED | SOLVED | unchanged |
| DMSMVR-4196 | pattern:bypass-block-skip-link | SOLVED | SOLVED | unchanged |
| DMSMVR-4195 | pattern:focus-moves-into-region-on-open | SOLVED | SOLVED | unchanged |
| DMSMVR-5055 | pattern:composite-arrow-traversal | SOLVED | SOLVED | unchanged |
| DMSMVR-5110 | pattern:composite-arrow-traversal | SOLVED | SOLVED | unchanged |
| DMSMVR-5192 | pattern:composite-arrow-boundary | FIX-REFUSED | FIX-REFUSED | unchanged |
| DMSMVR-5071 | pattern:pointer-activation-reaches-target | REFUSED | REFUSED | unchanged |
| DMSMVR-4584 | pattern:dialog-focus-management | REFUSED | REFUSED | unchanged |

## Phase5 fallback

Before: {"PR-READY":10}
After:  {"PR-READY":10}

| key | compileKey | before | after | cause |
|---|---|---|---|---|
| DMSMVR-4569 | act:97a4e1 | PR-READY | PR-READY | unchanged |
| DMSMVR-4913 | act:97a4e1 | PR-READY | PR-READY | unchanged |
| DMSMVR-4209 | pattern:generic-wrapper-has-no-aria-label | PR-READY | PR-READY | unchanged |
| DMSMVR-4196 | pattern:bypass-block-skip-link | PR-READY | PR-READY | unchanged |
| DMSMVR-4195 | pattern:focus-moves-into-region-on-open | PR-READY | PR-READY | unchanged |
| DMSMVR-5055 | pattern:composite-arrow-traversal | PR-READY | PR-READY | unchanged |
| DMSMVR-5110 | pattern:composite-arrow-traversal | PR-READY | PR-READY | unchanged |
| DMSMVR-5192 | pattern:composite-arrow-boundary | PR-READY | PR-READY | unchanged |
| DMSMVR-5071 | pattern:pointer-activation-reaches-target | PR-READY | PR-READY | unchanged |
| DMSMVR-4584 | pattern:dialog-focus-management | PR-READY | PR-READY | unchanged |
