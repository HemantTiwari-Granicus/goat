/**
 * The per-project profile — north-star §6's "onboarding a project means
 * writing a profile, nothing more", as a type.
 *
 * ## Why this exists at all
 *
 * Measured 2026-08-25 on the MOS-1850 re-run: `grep ProjectProfile packages/`
 * returned nothing. So the storybook path, the build command and the test
 * command were typed into the fix prompt **by hand**, and the seat had no map
 * of which stories render a Checkbox. It spent rounds 1 and 2 — $1.53 and 15
 * minutes — inside `FormFieldCheckbox`, because that is the phrase in the
 * ticket title, and never looked at the standalone `Checkbox` story that
 * composes it and *can* reach the defect. The abstention it eventually wrote
 * said the defect was ungradeable through any story. That was false, and the
 * story that falsifies it is one line of this index.
 *
 * ## No absolute paths, ever
 *
 * Every path here is repo-relative. A profile carrying `/Users/someone/...`
 * is a profile that works on one machine, and the prompt built from it would
 * differ byte-for-byte between two hosts — which makes two runs
 * incomparable. The caller supplies the checkout root at call time; the
 * profile describes the *shape* of the project, never its location.
 *
 * ## The one field that is not allowed a default
 *
 * `substrate.watchesSource`. See `SubstrateProfile`.
 */

/** Which kind of UI the verifier drives. */
export type UiKind = 'storybook' | 'dev-server';

/**
 * Whether a write to source becomes visible in the served UI on its own.
 *
 * **`watchesSource` is required and has no default.** `packages/runner` waits
 * for the served app to catch up after a write, on the stated assumption that
 * "a dev server rebuilds on its own schedule". Mosaic does not work that way:
 * `packages/storybook` depends on `@simpleview/sv-mosaic: workspace:*`, whose
 * `exports` resolve to `dist/esm`, and neither `vite.config.ts` nor
 * `.storybook/main.ts` aliases the package to `src`. Storybook serves
 * **prebuilt** output, and `build:esm` is a manual step. The runner would wait
 * for a rebuild that never comes and report a fail-closed verdict against a
 * fix that is real.
 *
 * A default of `true` here would be exactly the defect shape CLAUDE.md names —
 * optional, with a safe-looking default, where the safe-looking answer is a
 * claim nobody checked. So the schema refuses a profile that omits it, and
 * refuses one that says `false` without naming the `rebuild` command that
 * makes a change visible.
 */
export interface SubstrateProfile {
  /** Does a source write reach the served UI with no further command? */
  readonly watchesSource: boolean;
  /**
   * The command that makes a source change visible when `watchesSource` is
   * false. Required in that case, and forbidden to be empty. `null` only when
   * `watchesSource` is true.
   */
  readonly rebuild: string | null;
}

/** Where the UI under test lives, and how to reach a case in it. */
export interface UiProfile {
  readonly kind: UiKind;
  /** Repo-relative root of the UI workspace, e.g. `packages/storybook`. */
  readonly root: string;
  /** Repo-relative directory holding story files, e.g. `packages/storybook/stories`. */
  readonly storiesRoot: string;
  /** How the UI is served for a verification run. */
  readonly serve: string;
  /** The port `serve` listens on. */
  readonly port: number;
  /**
   * Import specifiers that mean "the library under test", e.g. `#mosaic`.
   *
   * Supplied per project rather than guessed: `readLibraryComponents` uses it
   * to decide which imports in a story file name a component of the library,
   * and a wrong prefix builds an index whose absences mean nothing.
   *
   * Declared here as well as in the schema because the two had drifted — the
   * schema required it and this interface omitted it, so a `ProjectProfile`
   * built by hand type-checked while missing a field the loader guarantees.
   */
  readonly libraryPrefixes: readonly string[];
  readonly substrate: SubstrateProfile;
}

/** The commands a seat needs to work in this project. */
export interface CommandProfile {
  readonly install: string;
  readonly test: string;
  /** Whole-project build. May be the same as `ui.substrate.rebuild`. */
  readonly build: string;
}

export interface ProjectProfile {
  /** Stable id, used to name the profile file and to key ledger rows. */
  readonly id: string;
  /** One line a human can read: what this project is. */
  readonly description: string;
  /** Repo-relative roots the fixer may edit, e.g. `packages/mosaic/src`. */
  readonly sourceRoots: readonly string[];
  readonly commands: CommandProfile;
  readonly ui: UiProfile;
}

/**
 * Why a story file is associated with a component name.
 *
 * Recorded per association rather than collapsed into a flat list, because the
 * three signals are not equally strong and a reader is entitled to know which
 * one fired:
 *
 * - `title` — the CSF title's last segment names the component. Strongest.
 * - `filename` — the story file is named after the component.
 * - `import` — the story file imports the component from the library. This one
 *   over-associates on purpose: a story importing `Button` for a decorator is
 *   listed under `Button`. Honest, and the caller can filter on `reason`.
 */
export type StoryReason = 'title' | 'filename' | 'import';

export interface StoryEntry {
  /** The storybook id, e.g. `components-checkbox--playground`. */
  readonly id: string;
  /** The CSF title, e.g. `Components/Checkbox`. */
  readonly title: string;
  /** The exported story name, e.g. `Playground`. */
  readonly name: string;
  /** Repo-relative path of the story file. */
  readonly file: string;
}

export interface ComponentStories {
  readonly component: string;
  readonly reasons: readonly StoryReason[];
  readonly stories: readonly StoryEntry[];
}

export interface StoryIndex {
  /** Every story found, in file then declaration order. */
  readonly stories: readonly StoryEntry[];
  /** Component name → the stories that reference it. */
  readonly byComponent: readonly ComponentStories[];
  /**
   * Story files that were read but yielded no story id, with the reason.
   *
   * Reported rather than dropped: an index built from 61 files that silently
   * parsed 40 of them is an index whose absences mean nothing.
   */
  readonly skipped: readonly { readonly file: string; readonly reason: string }[];
  /** How many `.stories.*` files were read. A zero here is not an empty project. */
  readonly filesRead: number;
}
