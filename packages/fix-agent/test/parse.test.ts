/**
 * The reader is the trust boundary, so it is tested as one.
 *
 * Every case here is a reply a model actually produces sooner or later: prose
 * wrapped around the block, two blocks because it "showed its working", a fence
 * it forgot to close, a helpful extra field, a path with a `..` in it. A lenient
 * reader recovers a patch from most of these — and the half it recovers is the
 * half it invented, which then lands on disk.
 */
import { describe, it, expect } from 'vitest';
import { parseModelReply } from '../src/parse.js';

const block = (json: string): string => ['```wcag-patch', json, '```'].join('\n');
const good = JSON.stringify({ changes: ['did a thing'], files: [{ path: 'containers/a.html', content: 'x' }] });

describe('parseModelReply', () => {
  it('accepts exactly one well-formed block', () => {
    const result = parseModelReply(block(good));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.files).toEqual([{ path: 'containers/a.html', content: 'x' }]);
    expect(result.document.changes).toEqual(['did a thing']);
  });

  it('accepts a block wrapped in prose, because only the block is read', () => {
    const reply = `Sure — here is the patch.\n\n${block(good)}\n\nLet me know if you want anything else.`;
    expect(parseModelReply(reply).ok).toBe(true);
  });

  it('accepts an empty file list — that is the model declining, not a parse failure', () => {
    const result = parseModelReply(
      block(JSON.stringify({ changes: ['the defect is in a component not in scope'], files: [] })),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.files).toHaveLength(0);
  });

  it('reads a file whose content contains triple backticks', () => {
    // The fence is found line-by-line, and a JSON string cannot hold a literal
    // line break — so a ``` inside the content is escaped and cannot be mistaken
    // for the closing fence. A character-scanning reader gets this wrong on any
    // Markdown or template-literal source.
    const content = 'before\n```\nfenced\n```\nafter';
    const result = parseModelReply(
      block(JSON.stringify({ changes: ['x'], files: [{ path: 'containers/a.md', content }] })),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.document.files[0]?.content).toBe(content);
  });

  it.each([
    ['no block at all', 'I would fix it by holding the boundary.'],
    ['a block with the wrong info string', '```json\n{"changes":[],"files":[]}\n```'],
    ['two blocks', `${block(good)}\n${block(good)}`],
    ['an unclosed block', '```wcag-patch\n{"changes":["x"],"files":[]}'],
    ['invalid JSON', block('{ changes: ["x"] }')],
    ['a JSON array', block('[]')],
    ['an extra top-level field', block(JSON.stringify({ changes: ['x'], files: [], notes: 'hi' }))],
    ['no changes', block(JSON.stringify({ files: [] }))],
    ['empty changes', block(JSON.stringify({ changes: [], files: [] }))],
    ['a blank change line', block(JSON.stringify({ changes: ['  '], files: [] }))],
    ['files as an object', block(JSON.stringify({ changes: ['x'], files: {} }))],
    ['a file with an extra field', block(JSON.stringify({ changes: ['x'], files: [{ path: 'a', content: 'b', mode: 644 }] }))],
    ['a missing content', block(JSON.stringify({ changes: ['x'], files: [{ path: 'a' }] }))],
    ['a non-string content', block(JSON.stringify({ changes: ['x'], files: [{ path: 'a', content: 3 }] }))],
    ['an empty path', block(JSON.stringify({ changes: ['x'], files: [{ path: ' ', content: 'b' }] }))],
    ['an absolute path', block(JSON.stringify({ changes: ['x'], files: [{ path: '/etc/passwd', content: 'b' }] }))],
    ['a Windows path', block(JSON.stringify({ changes: ['x'], files: [{ path: 'C:\\x\\a.html', content: 'b' }] }))],
    ['a backslash path', block(JSON.stringify({ changes: ['x'], files: [{ path: 'containers\\a.html', content: 'b' }] }))],
    ['a traversal path', block(JSON.stringify({ changes: ['x'], files: [{ path: '../../etc/passwd', content: 'b' }] }))],
    [
      'the same file twice',
      block(
        JSON.stringify({
          changes: ['x'],
          files: [
            { path: 'containers/a.html', content: 'one' },
            { path: 'containers/a.html', content: 'two' },
          ],
        }),
      ),
    ],
  ])('refuses %s', (_name, reply) => {
    const result = parseModelReply(reply);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // The message is quoted into the retry and into the refusal's evidence, so
    // an empty or generic one costs a whole extra model call to diagnose.
    expect(result.error.length).toBeGreaterThan(20);
  });

  it('names the offending path in the error, not just the position', () => {
    const result = parseModelReply(
      block(JSON.stringify({ changes: ['x'], files: [{ path: '../secrets', content: 'b' }] })),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('../secrets');
  });
});
