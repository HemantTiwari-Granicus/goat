// Added comment lines, and added lines that look like disabled code.
//
// D-culture rule 3 (2026-08-21): a comment earns its place when the host
// codebase already comments that sort of thing in similar places, or when the
// change touches critical functionality. Never to explain the agent to its
// reviewer. Rule 4: never comment out code.
//
// Neither rule is decidable by a script — "does the host comment this sort of
// thing" is a judgment about a codebase, and this file makes no judgments. It
// counts, and it hands a human a short list to look at. That is why every
// result here is a WARNING and none of them fail a run.
//
// The disabled-code heuristic is deliberately narrow. It fires on a commented
// line whose remainder parses as code-shaped — an assignment, a call, a JSX
// tag, a closing brace — and not on prose. Measured against the five STABLE-5
// branches on 2026-08-21: zero hits, matching the manual sweep that had
// already cleared them by hand.

const LINE_COMMENT = /^\s*(\/\/|#)\s?(.*)$/;
const BLOCK_COMMENT_LINE = /^\s*(\/\*+|\*\/|\*)\s?(.*)$/;

/**
 * Is this added line a comment of any kind?
 * @param {string} line
 * @returns {{ isComment: boolean, body: string }}
 */
export function readComment(line) {
  const m = LINE_COMMENT.exec(line);
  if (m !== null) return { isComment: true, body: m[2] ?? '' };
  const b = BLOCK_COMMENT_LINE.exec(line);
  if (b !== null) return { isComment: true, body: b[2] ?? '' };
  return { isComment: false, body: '' };
}

// Code-shaped remainders. Each pattern is anchored so that ordinary prose
// containing a bracket or a semicolon does not trip it.
const CODE_SHAPES = [
  /^[A-Za-z_$][\w$.]*\s*=\s*[^=]/, //            foo = bar
  /^(const|let|var|function|class|import|export|return|await)\b/, // keyword
  /^[A-Za-z_$][\w$.]*\([^)]*\)\s*[;,]?\s*$/, //  doThing(a, b);
  /^<\/?[A-Za-z][\w.-]*[\s/>]/, //               <Component ... or </div>
  /^[)}\]]+[;,]?\s*$/, //                        }); or ]
  /^[A-Za-z_$][\w$]*\s*:\s*\S.*[,;]\s*$/, //     key: value,
];

/**
 * @param {string} body the comment's text, marker already stripped
 * @returns {boolean}
 */
export function looksLikeDisabledCode(body) {
  const t = body.trim();
  if (t.length === 0) return false;
  // A sentence is prose even when it ends in a bracket-heavy clause.
  if (/\s(the|a|an|is|are|to|of|and|but|so|because|when|if|that)\s/i.test(t) && !/[;{}]$/.test(t)) {
    return false;
  }
  return CODE_SHAPES.some((re) => re.test(t));
}

/**
 * @param {readonly {path: string, line: string}[]} addedLines
 * @param {{ commentWarnAt?: number }} [options]
 */
export function scanComments(addedLines, options = {}) {
  // Zero is a real threshold ("warn on any added comment"), so `?? 8` rather
  // than `|| 8`: `||` would silently promote 0 to 8 and the strictest setting
  // would become the loosest.
  const warnAt = options.commentWarnAt ?? 8;
  const commentLines = [];
  const disabledCode = [];
  for (const { path, line } of addedLines) {
    const { isComment, body } = readComment(line);
    if (!isComment) continue;
    commentLines.push({ path, line: line.trim() });
    if (looksLikeDisabledCode(body)) disabledCode.push({ path, line: line.trim() });
  }
  return {
    commentLines,
    disabledCode,
    warnAt,
    overThreshold: commentLines.length > warnAt,
  };
}
