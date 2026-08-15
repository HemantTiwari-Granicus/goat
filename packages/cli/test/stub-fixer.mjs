/**
 * A stand-in for the injected fixer. The stub runner in this directory never
 * calls `deps.fix`, so all this needs to do is exist and export something
 * callable, so `resolveFixer` accepts it and the pipeline reaches the runner.
 */
export function fix(request) {
  return { ok: false, reason: `stub fixer: no transform for ${request?.compileKey ?? 'unknown key'}` };
}
