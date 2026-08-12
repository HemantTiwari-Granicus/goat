/**
 * A stand-in for the injected fixer.
 *
 * Track C does not own a fixer and does not default to one: the runner takes it
 * as a dependency so Track B can replace it. This module exists only so the
 * injection path itself can be tested.
 */
export function fix(request) {
  return { ok: false, reason: `stub fixer: no transform for ${request?.compileKey ?? 'unknown key'}` };
}
