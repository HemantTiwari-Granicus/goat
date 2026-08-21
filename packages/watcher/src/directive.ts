import type { ObservationSignal } from './observation.js';

/**
 * The explicit directive line.
 *
 * A human writes one of these on a line by itself to tell the watcher what a
 * comment means. It exists because two of the signals this component acts on
 * have no field on any tracker to read them from:
 *
 *  - **`defect-alive`** — NORTH-STAR rule 4's stop-the-line trigger. GitHub and
 *    Jira both record *that* someone commented, never that what they said was
 *    "the defect the verifier passed is still there".
 *  - **`no-action`** — "this comment is chatter". Without it, every "thanks,
 *    will do" on a thread parks the ticket, because undirected prose is
 *    unreadable by construction (see `decide.ts`).
 *
 * The other verbs are conveniences for the Phase-A notes channel, where there is
 * no PR thread to carry a review state.
 *
 * **A missing directive is not a default.** A comment with no directive and no
 * platform signal parks the ticket. That is the whole point: the watcher can
 * read structure and it can read a line a human typed on purpose, and it says so
 * when it can read neither, rather than guessing from the prose in between.
 */

/** Matches a whole line of the form `wcag-bot: <verb>` or `wcag-bot: reject <label>`. */
const DIRECTIVE_LINE = /^[\s>*_-]*wcag-bot\s*:\s*(.+?)\s*$/i;

export interface Directive {
  /**
   * `'unknown'` is a real member, not an error case: someone typed the
   * `wcag-bot:` prefix on purpose and got the verb wrong, and that is different
   * from having written no directive at all.
   */
  readonly signal: ObservationSignal | 'reject' | 'unknown';
  /** Present only for `reject`, which ARCHITECTURE §6 requires to carry a failure-mode label. */
  readonly label: string | null;
  /** The line as written, for the journal and for the escalation text. */
  readonly raw: string;
}

const SIMPLE_VERBS: Readonly<Record<string, ObservationSignal>> = {
  'defect-alive': 'defect-alive',
  'no-action': 'no-action',
  rework: 'pr-changes-requested',
  approve: 'pr-approved',
  merged: 'pr-merged',
  'qe-pass': 'ticket-closed-passed',
  'qe-fail': 'ticket-moved-to-rework',
};

export const DIRECTIVE_VERBS: readonly string[] = [...Object.keys(SIMPLE_VERBS), 'reject'];

/**
 * Read every directive in a comment body.
 *
 * Returns **all** of them, not the first. A body carrying two different verbs is
 * a body whose meaning the author and the watcher may not agree on, and the
 * caller refuses it rather than picking one — see `decide.ts`. Picking the first
 * would make `wcag-bot: no-action` followed by `wcag-bot: defect-alive` silence
 * a stop-the-line report.
 */
export function parseDirectives(body: string): readonly Directive[] {
  const out: Directive[] = [];
  for (const line of body.split(/\r?\n/)) {
    const m = DIRECTIVE_LINE.exec(line);
    if (m === null) continue;
    const rest = (m[1] ?? '').trim();
    const raw = line.trim();

    const simple = SIMPLE_VERBS[rest.toLowerCase()];
    if (simple !== undefined) {
      out.push({ signal: simple, label: null, raw });
      continue;
    }

    const reject = /^reject\b[\s:]*(.*)$/i.exec(rest);
    if (reject !== null) {
      const label = (reject[1] ?? '').trim();
      // A `reject` with no label is NOT a reject with an empty label. The
      // driver refuses `humanRejects('')` on purpose — ARCHITECTURE §6 makes
      // that label the input to prompt and pattern-library work, so a blank one
      // would put a row nobody wrote into that table. Reported as unknown, which
      // parks the ticket and asks the human for the label.
      if (label.length > 0) {
        out.push({ signal: 'reject', label, raw });
        continue;
      }
    }

    // An unrecognised verb is recorded, not ignored. Someone typed the prefix on
    // purpose; a typo in a directive must not read as ordinary prose, because
    // ordinary prose is exactly what `wcag-bot:` was used to escape.
    out.push({ signal: 'unknown', label: rest.length > 0 ? rest : null, raw });
  }
  return out;
}

/** A directive whose verb was recognised. */
export type KnownDirective = Directive & { readonly signal: Exclude<Directive['signal'], 'unknown'> };

/** True when `parseDirectives` could not map the verb. */
export function isUnknownDirective(d: Directive): boolean {
  return d.signal === 'unknown';
}

/** The narrowing counterpart, so a caller that has already refused the unknown ones keeps the type. */
export function isKnownDirective(d: Directive): d is KnownDirective {
  return d.signal !== 'unknown';
}
