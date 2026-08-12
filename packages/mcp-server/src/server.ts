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
import { McpProtocol, serveStdio } from './jsonrpc.js';
import { SessionStore } from './sessions.js';
import { createTools } from './tools.js';

export const SERVER_NAME = 'wcag-bot';
export const SERVER_VERSION = '0.0.1';

/** Build a server with its own session store. Exported so tests can drive it in-process. */
export function createProtocol(store: SessionStore = new SessionStore()): McpProtocol {
  return new McpProtocol({ name: SERVER_NAME, version: SERVER_VERSION }, createTools(store));
}

export async function main(): Promise<void> {
  const protocol = createProtocol();
  process.stderr.write(
    `${SERVER_NAME} ${SERVER_VERSION} — stdio MCP server, ${protocol.tools.length} tools, no API key\n`,
  );
  await serveStdio(protocol, { input: process.stdin, output: process.stdout });
}

// Run only when executed, not when imported by the CLI or a test.
const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;

if (invokedDirectly) {
  main().catch((err: unknown) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  });
}
