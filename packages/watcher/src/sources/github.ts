import { SourceUnavailableError } from '../errors.js';
import { digestOf, observationId, type Observation, type ObservationSignal, type SurfaceSnapshot, type WatchSource } from '../observation.js';
import { realRunProcess, type RunProcess } from '../process.js';

/**
 * The PR surface — TICKET-CALIBRATION §3a's first of "both surfaces".
 *
 * Reads one PR through `gh pr view --json`. `gh` is started as a subprocess and
 * finds its own authentication in the operator's environment, which is how this
 * package satisfies NORTH-STAR §9's *"the bot holds no credential and never
 * will — cursor owns it; this repo starts a process."* There is no token field
 * anywhere in this file.
 *
 * **Read-only by construction.** The only `gh` verb this file can emit is
 * `pr view`; it is a constant in `GH_ARGS`, not a parameter, so no caller can
 * turn this source into a writer by passing a different one.
 */

/** The `gh pr view` fields this source reads. */
const GH_FIELDS = 'number,state,isDraft,mergedAt,url,reviews,comments' as const;

export interface GitHubSourceConfig {
  /** `owner/name`. */
  readonly repo: string;
  readonly prNumber: number;
  /** Where to start `gh`. Its own repo detection is not relied on. */
  readonly cwd: string;
  readonly binary?: string;
  readonly runProcess?: RunProcess;
}

/** The subset of `gh pr view --json` output this source needs. */
interface GhPullRequest {
  readonly number?: number;
  readonly state?: string;
  readonly mergedAt?: string | null;
  readonly reviews?: readonly GhReview[];
  readonly comments?: readonly GhComment[];
}
interface GhReview {
  readonly id?: string;
  readonly state?: string;
  readonly body?: string;
  readonly submittedAt?: string;
  readonly author?: { readonly login?: string };
}
interface GhComment {
  readonly id?: string;
  readonly body?: string;
  readonly createdAt?: string;
  readonly author?: { readonly login?: string };
}

/**
 * GitHub review states this source maps, and the ones it deliberately does not.
 *
 * `COMMENTED` is absent on purpose. It is a review with an opinion and no
 * verdict — GitHub's own way of saying "I have something to say and I am not
 * blocking on it" — so mapping it to either rework or approval would invent a
 * verdict the reviewer declined to give. It arrives as prose, which is what it
 * is, and prose parks the ticket unless something explains it.
 *
 * `PENDING` (an unsubmitted draft review) and `DISMISSED` (a verdict a
 * maintainer revoked) are absent for the opposite reason: neither is a verdict
 * that stands.
 */
const REVIEW_STATES: Readonly<Record<string, ObservationSignal>> = {
  APPROVED: 'pr-approved',
  CHANGES_REQUESTED: 'pr-changes-requested',
};

function reviewSignal(state: string | undefined): ObservationSignal | null {
  return state === undefined ? null : (REVIEW_STATES[state.toUpperCase()] ?? null);
}

export function createGitHubSource(config: GitHubSourceConfig): WatchSource {
  const run = config.runProcess ?? realRunProcess;
  const binary = config.binary ?? 'gh';

  return {
    surface: 'pr',
    async snapshot(): Promise<SurfaceSnapshot> {
      const args = ['pr', 'view', String(config.prNumber), '--repo', config.repo, '--json', GH_FIELDS];
      const result = await run(binary, args, { cwd: config.cwd });
      if (result.code !== 0) {
        throw new SourceUnavailableError(
          'pr',
          `\`${binary} ${args.join(' ')}\` exited ${String(result.code)}: ${result.stderr.trim() || '(no stderr)'}`,
        );
      }

      let pr: GhPullRequest;
      try {
        pr = JSON.parse(result.stdout) as GhPullRequest;
      } catch (err) {
        throw new SourceUnavailableError('pr', `could not parse gh output as JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (typeof pr !== 'object' || pr === null) {
        throw new SourceUnavailableError('pr', 'gh returned something that is not a JSON object');
      }

      const observations: Observation[] = [];

      // The merge and close facts first. They are properties of the PR, not
      // comments, so their ids are derived from the PR itself and stay stable
      // across polls.
      const merged = typeof pr.mergedAt === 'string' && pr.mergedAt.length > 0;
      if (merged) {
        observations.push({
          surface: 'pr',
          id: observationId('pr', `${config.prNumber}#merged`),
          at: pr.mergedAt as string,
          author: '',
          signal: 'pr-merged',
          body: `PR #${config.prNumber} merged at ${pr.mergedAt as string}`,
          digest: digestOf(`merged:${pr.mergedAt as string}`),
        });
      } else if ((pr.state ?? '').toUpperCase() === 'CLOSED') {
        observations.push({
          surface: 'pr',
          id: observationId('pr', `${config.prNumber}#closed`),
          at: '',
          author: '',
          signal: 'pr-closed-unmerged',
          body: `PR #${config.prNumber} was closed without being merged`,
          digest: digestOf(`closed:${config.prNumber}`),
        });
      }

      for (const [index, review] of (pr.reviews ?? []).entries()) {
        const native = review.id ?? `review-${index}`;
        const body = review.body ?? '';
        const signal = reviewSignal(review.state);
        observations.push({
          surface: 'pr',
          id: observationId('pr', `review/${native}`),
          at: review.submittedAt ?? '',
          author: review.author?.login ?? '',
          signal,
          // An approving or requesting review with an empty body still has to
          // carry text, or its journal row reads as a comment nobody wrote. The
          // state is the content in that case.
          body: body.trim().length > 0 ? body : `(review state ${review.state ?? 'unknown'} with no body)`,
          digest: digestOf(`${review.state ?? ''}\n${body}`),
        });
      }

      for (const [index, comment] of (pr.comments ?? []).entries()) {
        const native = comment.id ?? `comment-${index}`;
        const body = comment.body ?? '';
        observations.push({
          surface: 'pr',
          id: observationId('pr', `comment/${native}`),
          at: comment.createdAt ?? '',
          author: comment.author?.login ?? '',
          signal: null,
          body,
          digest: digestOf(body),
        });
      }

      return { surface: 'pr', observations };
    },
  };
}
