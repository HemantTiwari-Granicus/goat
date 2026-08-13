/**
 * Reading the model's reply. **Strict, line-based, and deterministic.**
 *
 * The one structural fact this rests on: a JSON string cannot contain a literal
 * line break — it has to be escaped as `\n` — so a line whose whole content is
 * three backticks is *necessarily* outside the JSON. That makes the fence
 * unambiguous even when the patched file itself contains backticks, which a
 * character-scanning "find the next ```" would get wrong on any Markdown or
 * template-literal source.
 *
 * Strictness is not fastidiousness here. Everything downstream treats the parsed
 * object as the model's whole intent: a lenient reader that "recovers" a patch
 * from a half-formatted reply is inventing the half it could not read, and the
 * half it invents lands on disk.
 */
import { PATCH_FENCE } from './prompt.js';

/** One file, as the model returned it: the complete new contents. */
export interface ModelPatchFile {
  readonly path: string;
  readonly content: string;
}

export interface ModelPatchDocument {
  readonly changes: readonly string[];
  /** Possibly empty — that is the model's explicit refusal, not a parse failure. */
  readonly files: readonly ModelPatchFile[];
}

export type ParseResult =
  | { readonly ok: true; readonly document: ModelPatchDocument }
  /** `error` is quoted verbatim into the one retry, and into the refusal's evidence. */
  | { readonly ok: false; readonly error: string };

const OPEN = new RegExp(`^\\s*\`\`\`${PATCH_FENCE}\\s*$`);
const CLOSE = /^\s*```\s*$/;

/** The allowlist. An unexpected key means the model answered a different question. */
const ALLOWED_KEYS = ['changes', 'files'] as const;
const ALLOWED_FILE_KEYS = ['path', 'content'] as const;

export function parseModelReply(reply: string): ParseResult {
  const lines = reply.split(/\r?\n/);
  const opens: number[] = [];
  for (let i = 0; i < lines.length; i++) if (OPEN.test(lines[i] as string)) opens.push(i);

  if (opens.length === 0) {
    return {
      ok: false,
      error:
        `the reply contains no \`\`\`${PATCH_FENCE} block. The whole answer must be one fenced ` +
        `block with that exact info string.`,
    };
  }
  if (opens.length > 1) {
    return {
      ok: false,
      error:
        `the reply contains ${opens.length} \`\`\`${PATCH_FENCE} blocks and must contain exactly ` +
        `one. Two blocks are two answers, and choosing between them would be a guess.`,
    };
  }

  const start = (opens[0] as number) + 1;
  let end = -1;
  for (let i = start; i < lines.length; i++) {
    if (CLOSE.test(lines[i] as string)) {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { ok: false, error: `the \`\`\`${PATCH_FENCE} block is never closed with \`\`\`.` };
  }

  const body = lines.slice(start, end).join('\n');
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch (error) {
    return { ok: false, error: `the block is not valid JSON: ${(error as Error).message}` };
  }
  return validateDocument(raw);
}

function validateDocument(raw: unknown): ParseResult {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: `the block must contain a JSON object; it contains ${describe(raw)}.` };
  }
  const obj = raw as Record<string, unknown>;

  const unexpected = Object.keys(obj).filter((k) => !ALLOWED_KEYS.includes(k as (typeof ALLOWED_KEYS)[number]));
  if (unexpected.length > 0) {
    return {
      ok: false,
      error: `unexpected field(s) ${unexpected.join(', ')}; the object takes exactly "changes" and "files".`,
    };
  }

  const changes = obj['changes'];
  if (!Array.isArray(changes) || changes.length === 0) {
    return { ok: false, error: '"changes" must be a non-empty array of strings describing what you did.' };
  }
  for (const c of changes) {
    if (typeof c !== 'string' || c.trim() === '') {
      return { ok: false, error: `"changes" contains ${describe(c)}; every entry must be a non-empty string.` };
    }
  }

  const files = obj['files'];
  if (!Array.isArray(files)) {
    return { ok: false, error: '"files" must be an array (use [] to decline, with your reason in "changes").' };
  }

  const parsed: ModelPatchFile[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of files.entries()) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      return { ok: false, error: `files[${index}] is ${describe(entry)}; each entry is {path, content}.` };
    }
    const file = entry as Record<string, unknown>;
    const extra = Object.keys(file).filter(
      (k) => !ALLOWED_FILE_KEYS.includes(k as (typeof ALLOWED_FILE_KEYS)[number]),
    );
    if (extra.length > 0) {
      return { ok: false, error: `files[${index}] has unexpected field(s) ${extra.join(', ')}; only path and content.` };
    }
    const path = file['path'];
    const content = file['content'];
    if (typeof path !== 'string' || path.trim() === '') {
      return { ok: false, error: `files[${index}].path is ${describe(path)}; it must be a repo-relative path.` };
    }
    if (typeof content !== 'string') {
      return {
        ok: false,
        error:
          `files[${index}].content is ${describe(content)}; it must be a string holding the ` +
          `COMPLETE new contents of ${path}.`,
      };
    }
    // Refused here rather than left to the write boundary. `checkScope`
    // normalises `../x` to `x` before matching, so a traversal segment does not
    // escape the allowlist — but a path that means one thing to the reader and
    // another to the filesystem is a lie about location either way, and the
    // model was given repo-relative paths to copy.
    if (path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.includes('\\')) {
      return {
        ok: false,
        error: `files[${index}].path (${path}) must be repo-relative with forward slashes, exactly as listed in FILES IN SCOPE.`,
      };
    }
    if (path.split('/').includes('..')) {
      return { ok: false, error: `files[${index}].path (${path}) contains a ".." segment.` };
    }
    if (seen.has(path)) {
      return {
        ok: false,
        error: `${path} appears twice; return one entry per file, holding its complete final contents.`,
      };
    }
    seen.add(path);
    parsed.push({ path, content });
  }

  return { ok: true, document: { changes: changes as string[], files: parsed } };
}

function describe(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}
