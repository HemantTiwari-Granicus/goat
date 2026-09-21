#!/usr/bin/env node
/**
 * `wcag-mcp` — the stdio MCP server.
 *
 * Started by the host (Claude Code, Cursor) as a child process; speaks
 * newline-delimited JSON-RPC on stdin/stdout and nothing else. It holds no
 * credentials, opens no sockets, and calls no model: the host's model does the
 * one model-shaped step, and this process validates what comes back.
 *
 * **stdout is the protocol.** Anything else written there corrupts the stream
 * and the host reports an unexplained connection failure, so every diagnostic
 * goes to stderr.
 */
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { freezeAcceptanceTrust, type AcceptanceTrust } from '@wcag-bot/assertion-spec';
import { McpProtocol, serveStdio } from './jsonrpc.js';
import { SessionStore } from './sessions.js';
import { createTools } from './tools.js';

export const SERVER_NAME = 'wcag-bot';
export const SERVER_VERSION = '0.0.1';

/** Build a server with its own session store. Exported so tests can drive it in-process. */
export function createProtocol(store: SessionStore = new SessionStore(), options: { acceptanceTrust?: AcceptanceTrust } = {}): McpProtocol {
  return new McpProtocol({ name: SERVER_NAME, version: SERVER_VERSION }, createTools(store, options));
}

export async function main(): Promise<void> {
  const trustPath = process.env['WCAG_ACCEPTANCE_TRUST_PATH']?.trim();
  const acceptanceTrust = trustPath ? freezeAcceptanceTrust(JSON.parse(readFileSync(trustPath, 'utf8'))) : undefined;
  const protocol = createProtocol(undefined, acceptanceTrust ? { acceptanceTrust } : {});
  process.stderr.write(
    `${SERVER_NAME} ${SERVER_VERSION} — stdio MCP server, ${protocol.tools.length} tools, no API key\n`,
  );
  await serveStdio(protocol, { input: process.stdin, output: process.stdout });
}

/**
 * True when this module is the process entry point — `node dist/server.js`,
 * or the `wcag-mcp` bin — rather than being imported by the CLI or a test.
 *
 * Concatenating a `file://` prefix onto `argv1` by hand and letting `new URL`
 * parse the result relies on the parser's own leniency (it happens to
 * percent-encode a bare space and normalise a Windows `\` for the special
 * `file` scheme) rather than on a real contract — and it is not lenient
 * everywhere: any URL-reserved character in the path (`#`, `?`, `%`, …) that
 * this naive construction does not percent-encode desyncs the comparison from
 * `import.meta.url`, which Node built correctly for the real entry point. The
 * predicate then reads "imported", `main()` never runs, and the server exits
 * immediately with no diagnostic — a host reports that as an unexplained
 * connection failure. `pathToFileURL` is the dedicated, spec-correct
 * conversion on every platform, which is the comparison Node's own docs
 * recommend for "is this the entry module". Exported so the predicate is
 * testable without spawning a process (`server-process.test.ts` covers the
 * spawned case).
 */
export function isMainModule(argv1: string | undefined, moduleUrl: string): boolean {
  return argv1 !== undefined && moduleUrl === pathToFileURL(argv1).href;
}

// Run only when executed, not when imported by the CLI or a test.
const invokedDirectly = isMainModule(process.argv[1], import.meta.url);

if (invokedDirectly) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  });
}
