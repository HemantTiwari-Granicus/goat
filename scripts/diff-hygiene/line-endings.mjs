// Line-ending churn between a base ref and a branch.
//
// Measured 2026-08-21 on the STABLE-5 branches: MOS-1850 had stripped CRLF
// from ten files that carry it on `develop`, and MOS-1913 from three. Every
// line in those files then re-rendered as changed, which
//
//   - inflated MOS-1850's diff from 80/16 to 859/718, and MOS-1913's from
//     334/9 to 792/467, and
//   - made pre-existing commented-out code in Section.tsx read as
//     agent-authored during human review, costing a review round.
//
// The check is mechanical and has no judgment in it: a file whose base
// version uses one line ending and whose branch version uses another is a
// finding, whichever direction it went.
//
// A file the branch adds has no base version to disagree with, and is not a
// finding here. A file with genuinely mixed endings on the base is reported
// as `mixed-base` rather than compared, because "which ending should this
// file have" is then not a question this script can answer.

/** @typedef {{ path: string, base: 'crlf'|'lf'|'mixed'|'none', head: 'crlf'|'lf'|'mixed'|'none' }} FileEndings */

/**
 * Classify a file's line endings from its raw bytes.
 * @param {Buffer|Uint8Array} bytes
 * @returns {'crlf'|'lf'|'mixed'|'none'}
 */
export function classifyEndings(bytes) {
  const buf = Buffer.from(bytes);
  let crlf = 0;
  let loneLf = 0;
  for (let i = 0; i < buf.length; i += 1) {
    if (buf[i] !== 0x0a) continue;
    if (i > 0 && buf[i - 1] === 0x0d) crlf += 1;
    else loneLf += 1;
  }
  if (crlf === 0 && loneLf === 0) return 'none';
  if (crlf > 0 && loneLf > 0) return 'mixed';
  return crlf > 0 ? 'crlf' : 'lf';
}

/**
 * @param {readonly FileEndings[]} files
 * @returns {{ findings: {path: string, from: string, to: string}[], undecidable: {path: string, reason: string}[] }}
 */
export function findLineEndingChurn(files) {
  const findings = [];
  const undecidable = [];
  for (const f of files) {
    // Nothing to compare against: the branch created the file.
    if (f.base === 'none' && f.head !== 'none') continue;
    if (f.base === 'mixed') {
      undecidable.push({
        path: f.path,
        reason: 'the base version already mixes CRLF and LF, so there is no single correct ending to restore',
      });
      continue;
    }
    if (f.head === 'mixed') {
      findings.push({ path: f.path, from: f.base, to: 'mixed' });
      continue;
    }
    if (f.base !== f.head && f.base !== 'none' && f.head !== 'none') {
      findings.push({ path: f.path, from: f.base, to: f.head });
    }
  }
  return { findings, undecidable };
}
