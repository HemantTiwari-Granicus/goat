/** One validation issue: where it was, and what was wrong. */
export interface ParseIssue {
  readonly path: string;
  readonly message: string;
}

export interface ParseSuccess<T> {
  readonly ok: true;
  readonly value: T;
}

/**
 * A typed failure, never a throw. Malformed input to `parseJobReport` /
 * `parseRefuteReport` is a routine event (a job's stdout, a model's tool
 * call) — not an exceptional one — and the caller is a driver loop that must
 * keep running past one bad report, not unwind. Every issue carries a path,
 * so "what was wrong and where" is answerable without re-parsing.
 */
export interface ParseFailure {
  readonly ok: false;
  readonly issues: readonly ParseIssue[];
}

export type ParseResult<T> = ParseSuccess<T> | ParseFailure;
