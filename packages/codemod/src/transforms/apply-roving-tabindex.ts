/**
 * APG roving tabindex. DMSMVR-5055, -5110 — and the refusal that is the point
 * of the whole layer, DMSMVR-5192.
 *
 * **It refuses when the composite already binds `keydown`.**
 *
 * This transform is *additive*, and adding a second `keydown` listener does not
 * repair a wrong first one — both run, and the existing handler still moves
 * focus wherever it did before. Measured: injecting alongside DMSMVR-5192's
 * leaky handler left focus escaping exactly as it had, **while the transform
 * reported success.** That shipped once already.
 *
 * Repairing existing behaviour means rewriting logic whose shape is unknown,
 * which is authoring, not applying a recipe. `eval/phase2/RESULTS.md`: of the ten
 * tickets, three were repairs of existing logic and all three refused. *"Codemods
 * handle missing behaviour well and wrong behaviour not at all"* is the finding,
 * and this is where it is enforced.
 *
 * Two things the file layer changes about that guard, both strengthening it:
 *
 *  - **It scans every candidate file, not one.** In a repo the markup and the
 *    handler are routinely in different files, so a same-string check would have
 *    found nothing and injected happily next to the bug.
 *  - **It refuses a whole-file window.** Round 6: the guard once used a
 *    400-character window and refused a composite that binds nothing, because an
 *    unrelated `getElementById` sat nearby. The match is per-statement — a
 *    getter for *this* id, then a `keydown` binding on what it returned.
 */

import { idAttrSource, rx } from '../html/attrs.js';
import { locateUnique, filesMatching } from '../locate.js';
import { refuse, type SourceFile } from '../types.js';
import { injectBeforeLastScript, rovingMarker, ROVING_RECIPE } from './recipes.js';
import { isRefusal, param, type Transform } from './kit.js';

/** `document.getElementById('x')` / `querySelector('#x')`, with or without `document.`. */
const getterSource = (id: string): string =>
  `(?:document\\s*\\.\\s*)?(?:getElementById\\(\\s*['"\`]${rx(id)}['"\`]\\s*\\)|querySelector\\(\\s*['"\`]#${rx(id)}['"\`]\\s*\\))`;

const KEYDOWN = `addEventListener\\(\\s*['"\`]keydown['"\`]`;

export interface KeydownBinding {
  readonly path: string;
  readonly text: string;
  readonly via: 'direct' | 'variable';
}

/**
 * Does anything in this file set bind `keydown` to the composite?
 *
 * Exported because it is the guard, and a guard nobody can test in isolation is
 * a guard nobody has tested.
 */
export function findKeydownBindings(files: readonly SourceFile[], composite: string): KeydownBinding[] {
  const found: KeydownBinding[] = [];
  const direct = new RegExp(`${getterSource(composite)}\\s*\\.\\s*${KEYDOWN}`);
  const assigned = new RegExp(
    `(?:var|let|const)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*${getterSource(composite)}`,
    'g',
  );

  for (const file of files) {
    const hit = direct.exec(file.text);
    if (hit) found.push({ path: file.path, text: hit[0], via: 'direct' });

    assigned.lastIndex = 0;
    for (let m = assigned.exec(file.text); m; m = assigned.exec(file.text)) {
      const name = m[1] as string;
      // The variable may be bound in a different file from where it is declared
      // only via export/import, which this does not model; searching the whole
      // set here would produce false refusals on a common name like `root`.
      const binds = new RegExp(`\\b${rx(name)}\\s*\\.\\s*${KEYDOWN}`).exec(file.text);
      if (binds) found.push({ path: file.path, text: `${m[0]} … ${binds[0]}`, via: 'variable' });
    }
  }
  return found;
}

export const applyRovingTabindex: Transform = (context) => {
  const composite = param(context, 'composite');
  if (isRefusal(composite)) return composite;
  const id = composite.value;

  const host = locateUnique(context.files, new RegExp(idAttrSource(id)), `the composite element #${id}`);
  if (isRefusal(host)) return host;

  const bindings = findKeydownBindings(context.files, id);
  if (bindings.length > 0) {
    return refuse(
      'existing-behaviour',
      `#${id} already binds keydown. This transform only ADDS behaviour, and a second listener cannot undo ` +
        `what the first one does — both run. The defect here is wrong logic, not missing logic, and repairing ` +
        `it means rewriting a handler of unknown shape. Measured on DMSMVR-5192: injecting alongside the ` +
        `existing handler left focus escaping exactly as before while reporting success.`,
      bindings.map((b) => `${b.path}: ${b.text} (${b.via})`),
    );
  }

  if (context.files.some((f) => f.text.includes(rovingMarker(id)))) {
    return refuse(
      'no-change',
      `#${id} already has this recipe applied — its marker is present. Injecting it twice installs two ` +
        `competing listeners, which is the defect this transform refuses to create.`,
      [rovingMarker(id)],
    );
  }

  const target = pickInjectionTarget(context.files, host.file);
  if (isRefusal(target)) return target;

  const injected = injectBeforeLastScript(target.file.text, ROVING_RECIPE(id));
  if (!injected.ok) {
    return refuse('target-not-found', `no </script> to inject into in ${target.file.path}`, [target.file.path]);
  }

  return {
    ok: true,
    edits: [{ path: target.file.path, before: target.file.text, after: injected.text }],
    changes: [`applied the APG roving-tabindex recipe to #${id}, with the boundary held at both ends`],
    attributeChanges: [],
    notes:
      target.file.path === host.file.path
        ? []
        : [`the recipe went into ${target.file.path}; the composite is declared in ${host.file.path}`],
  };
};

/**
 * Prefer the file the composite lives in; otherwise the one file with a script.
 * Two candidates is an escalation, per PHASE5 §2.
 */
export function pickInjectionTarget(
  files: readonly SourceFile[],
  preferred: SourceFile,
): { ok: true; file: SourceFile } | ReturnType<typeof refuse> {
  if (preferred.text.includes('</script>')) return { ok: true, file: preferred };
  const withScript = filesMatching(files, /<\/script>/);
  if (withScript.length === 0) {
    return refuse(
      'target-not-found',
      `no <script> block in any candidate file to inject a behaviour recipe into. A bundled app has none, and ` +
        `choosing a module and an import point is authoring rather than applying a recipe.`,
      files.map((f) => `searched: ${f.path}`),
    );
  }
  if (withScript.length > 1) {
    return refuse(
      'ambiguous-target',
      `${withScript.length} candidate files contain a <script> block, and injecting into the wrong one gives a ` +
        `recipe that never runs on the page under test while reporting success.`,
      withScript.map((f) => `candidate: ${f.path}`),
    );
  }
  return { ok: true, file: withScript[0] as SourceFile };
}
