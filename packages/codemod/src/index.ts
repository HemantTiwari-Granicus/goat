/**
 * `@wcag-bot/codemod` — file transforms that report a patch, and a write
 * boundary that decides whether it lands.
 *
 * Read `types.ts` first: the whole design follows from *a patch is data, not a
 * side effect*. `createCodemodFixer()` is what the runner injects.
 */

export * from './types.js';
export { buildPatch, checkPatchScope, applyPatch, revertPatch, describePatch, type ApplyOptions, type ApplyResult, type RevertResult, type BuildPatchInput } from './patch.js';
export { createCodemodFixer, type CodemodFixerOptions } from './fixer.js';
export {
  checkScriptParses,
  dispositionForPath,
  FATAL_HTML_PARSE_CODES,
  TOLERATED_HTML_PARSE_CODES,
  guardTransformOutput,
  parserForPath,
  refuseIfUnparseable,
  scriptKindForPath,
  type ParseCheck,
  type ParseGuardDisposition,
  type SourceParser,
} from './parse-guard.js';
export {
  createFixer,
  createRunnerFixer,
  createRunnerPatchApplier,
  createRunnerPatchReverter,
  createRunnerTestHookScanner,
  isCodemodPatch,
  selectorsToIds,
  type CodemodFixHint,
} from './runner-adapter.js';
export { measureHouseStyle, nameEmission, PLAIN_FORM } from './house-style.js';
export { detectTestHooks, discoverTestFiles, looksLikeTestFile } from './test-hooks.js';
export { diffLines, type LineDiff } from './diff.js';
export {
  isWhitespaceOnlyHunk,
  scrubWhitespaceOnlyEdit,
  type ScrubbedEdit,
} from './whitespace-guard.js';
export { toRepoRelative, isInside } from './paths.js';
export { splitLines, detectEol, type Eol } from './text.js';
export { findAll, filesMatching, locateUnique, type Match } from './locate.js';
export { sectionWindow, type SectionWindow } from './html/section.js';
export {
  parseAttributes,
  getAttribute,
  hasAttribute,
  setAttribute,
  removeAttribute,
  escapeAttributeValue,
  idAttrSource,
  rx,
  type Attribute,
  type SetAttributeResult,
} from './html/attrs.js';
export { applyEdits, elementExtent, visibleText, type RangeEdit } from './html/edit.js';
export {
  TRANSFORMS,
  CODEMOD_NAMES,
  findKeydownBindings,
  ROVING_RECIPE,
  FOCUS_ON_OPEN_RECIPE,
  rovingMarker,
  focusOnOpenMarker,
  type Transform,
  type TransformContext,
  type TransformOk,
  type TransformResult,
} from './transforms/index.js';
