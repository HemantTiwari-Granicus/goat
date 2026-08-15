/**
 * The `ComponentDossier` type — discovery turned into a durable, SHA-stamped asset.
 *
 * TICKET-CALIBRATION.md §9 lever 2 ("Discovery becomes an asset"), amplified by
 * SESSION-REPORT-cost-critique.md's Lever 2: every cursor build job currently
 * re-explores the target repo inside its own context (prop chains, who consumes
 * a component, where it can be rendered under test). A dossier in the brief cuts
 * that re-exploration, plausibly 30-50% of a build job's tokens. ARCHITECTURE.md
 * §4 already names the underlying principle for run-generated fixtures — "They
 * are durable assets: the next ticket touching that component starts at source
 * 1" — and this package extends the same idea to discovery.
 *
 * The safety argument the whole design leans on (cost-critique, Lever 2 "Risk"):
 * staleness is cheap because verification is memoryless — a wrong dossier costs
 * a fix-authoring round, never a false pass. **That property only holds if the
 * dossier genuinely cannot reach the verifier.** See LEARNING.md §0 ("Verification
 * never learns. Only authoring learns.") and `test/authoring-only-guard.test.ts`,
 * which proves it mechanically rather than by convention.
 */

/**
 * A field whose absence is a fact, not a gap in the data.
 *
 * "I did not look for consumers" and "there are no consumers" are different
 * claims about the world, and collapsing them into one representation (e.g. an
 * empty array meaning both) silently upgrades "unknown" into "known-empty" the
 * moment anyone reads the field. A discriminated union keeps them apart at the
 * type level: `{status: 'known', value: []}` says the search ran and found
 * nothing; `{status: 'unknown'}` says the search never ran (or could not
 * complete), optionally with `reason` saying why or what would resolve it.
 *
 * Deliberately NOT modelled as `T | undefined` — an omitted/`undefined` field
 * does not survive `JSON.stringify` (`JSON.stringify({a: undefined})` is `'{}'`),
 * so "unknown" would silently vanish on the very first disk round-trip a real
 * dossier-caching path would perform. An explicit `status` tag survives it.
 */
export type Researched<T> =
  | { readonly status: 'known'; readonly value: T }
  | { readonly status: 'unknown'; readonly reason?: string };

/** One hop in the chain of components a prop travels through to reach the target. */
export interface PropChainEntry {
  /** Component name at this hop (as written in source, e.g. `Tooltip`). */
  readonly component: string;
  /** Repo-relative, POSIX-slashed path to the file this hop is defined in. */
  readonly file: string;
  /** Prop names passed at this hop (not values — values are not durable across tickets). */
  readonly props: readonly string[];
}

/** Where the component can be rendered under test. Mirrors the two substrates AssertionSpec allows. */
export type HarnessAddress =
  | { readonly kind: 'storybook'; readonly storyId: string }
  | { readonly kind: 'dev-server'; readonly route: string };

/**
 * A component dossier: discovery about one component in one repo, stamped with
 * the commit it was derived at.
 *
 * `componentPath` + `derivedAtSha` + `repoRoot` are the identity of the claim —
 * always required, never "unknown" (a dossier that cannot state what it is
 * about, and as of when, is not a dossier). Everything the author had to go
 * looking FOR uses `Researched<T>` so a gap in discovery is a recorded fact,
 * not a silent empty.
 */
export interface ComponentDossier {
  /** Repo-relative, POSIX-slashed path to the component's source file. */
  readonly componentPath: string;
  /** The full (or unambiguous abbreviated) git SHA this dossier describes the component AS OF. */
  readonly derivedAtSha: string;
  /**
   * Identifies which repo this dossier describes. Not guaranteed to be a
   * resolvable local filesystem path — a dossier may travel to a machine where
   * the target repo is checked out somewhere else entirely, or not at all yet.
   * `checkFreshness` / `checkDossierFreshness` (`freshness.ts`) take the local
   * checkout path as a separate, explicit argument for exactly this reason.
   */
  readonly repoRoot: string;
  /** The prop chain from the nearest reasonable root down to the target, one entry per hop. */
  readonly propChain: Researched<readonly PropChainEntry[]>;
  /** Repo-relative paths of files that import/render this component. */
  readonly consumers: Researched<readonly string[]>;
  /** Where this component can be rendered under test. */
  readonly harnessAddress: Researched<HarnessAddress>;
  /** Free-text notes on non-obvious behaviour (e.g. "MUI forwards onClose to the backdrop click too"). */
  readonly knownQuirks: Researched<readonly string[]>;
}

/** Why a freshness check could not produce a fresh/stale verdict. Never collapses into "fresh". */
export type UndeterminableReason =
  /** `derivedAtSha` does not resolve to a commit in this repo. */
  | 'sha-unknown-to-repo'
  /** `componentPath` did not exist at `derivedAtSha` — the dossier's own claim is not grounded. */
  | 'path-gone'
  /** `repoRoot`/the supplied local checkout is not inside a git working tree. */
  | 'not-a-git-repo'
  /** The `git` binary itself could not be launched. */
  | 'git-not-found'
  /** A git subprocess ran but exited non-zero for a reason not covered above. Defensive; should be rare. */
  | 'git-command-failed';

export type FreshnessResult =
  /** No commit touching `componentPath` since `derivedAtSha`. */
  | { readonly state: 'fresh' }
  /** At least one commit touching `componentPath` landed since `derivedAtSha`. */
  | { readonly state: 'stale'; readonly changedCommits: number }
  /**
   * The question could not be answered. NEVER treat this as "fresh" — an
   * errored check is not evidence the component is unchanged, it is an absence
   * of evidence. See the module doc on `checkFreshness` in `freshness.ts`.
   */
  | { readonly state: 'undeterminable'; readonly reason: UndeterminableReason; readonly detail: string };
