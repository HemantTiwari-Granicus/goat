/**
 * `@wcag-bot/driver` — the headless per-ticket driver skeleton.
 *
 * SESSION-REPORT-cost-critique §5: *"Headless per-ticket drivers + state files +
 * fresh short-context judgment calls + the watcher is not a cost proposal; it is
 * the system converging on its own architecture."* This package is the state
 * machine of ARCHITECTURE §6 as an executable, checkpointed, stage-scoped
 * driver.
 *
 * **This is a skeleton with real semantics.** Every collaborator is an injected
 * port; nothing here spawns a process, opens a socket, calls a model, pushes a
 * branch or writes to a tracker. The concrete implementations arrive in a
 * separate, reviewed change.
 */

export * from './errors.js';
export * from './json.js';
export * from './states.js';
export * from './slots.js';
export * from './stopline.js';
export * from './budget.js';
export * from './checkpoint.js';
export * from './judgment.js';
export * from './ports.js';
export * from './config.js';
export * from './driver.js';
export * from './testing.js';
