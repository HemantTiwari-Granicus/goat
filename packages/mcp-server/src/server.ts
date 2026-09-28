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
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { freezeAcceptanceTrust, type AcceptanceTrust } from '@wcag-bot/assertion-spec';
import { createHostAcceptanceContext, type HostAcceptanceContextResult } from '@wcag-bot/acceptance';
import { McpProtocol, serveStdio } from './jsonrpc.js';
import { SessionStore } from './sessions.js';
import { createTools } from './tools.js';

export const SERVER_NAME = 'wcag-bot';
export const SERVER_VERSION = '0.0.1';

/** Build a server with its own session store. Exported so tests can drive it in-process. */
export function createProtocol(
  store: SessionStore = new SessionStore(),
  options: { acceptanceTrust?: AcceptanceTrust; hostAcceptanceContext?: HostAcceptanceContextResult } = {},
): McpProtocol {
  return new McpProtocol({ name: SERVER_NAME, version: SERVER_VERSION }, createTools(store, options));
}

function jsonAt(path: string | undefined): unknown {
  if (path === undefined || path.trim() === '') return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // The shared creator returns a typed conservative refusal for malformed or
    // absent host configuration. Tool arguments never get this loading path.
    return undefined;
  }
}

/** The installed GOAT package, never the target repository a host happens to cd into. */
export function installedGoatRepository(moduleUrl = import.meta.url): string {
  return resolve(fileURLToPath(new URL('../../..', moduleUrl)));
}

/**
 * Host authority lives in process configuration, outside MCP tool arguments.
 * A server with no complete configuration is intentionally a narrow adapter.
 */
export function hostAcceptanceContextFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): HostAcceptanceContextResult | undefined {
  const profilePath = env['WCAG_ACCEPTANCE_PROFILE_PATH']?.trim();
  const manifestPath = env['WCAG_ACCEPTANCE_MANIFEST_PATH']?.trim();
  const trustPath = env['WCAG_ACCEPTANCE_TRUST_PATH']?.trim();
  if (!profilePath && !manifestPath && !trustPath) return undefined;
  return createHostAcceptanceContext({
    goatRepo: env['WCAG_ACCEPTANCE_GOAT_REPO']?.trim() || installedGoatRepository(),
    profile: jsonAt(profilePath),
    profileSource: profilePath ?? '',
    manifest: jsonAt(manifestPath),
    manifestAuthority: { kind: 'host-config', identity: manifestPath ?? '' },
    trust: jsonAt(trustPath),
  });
}

export async function main(): Promise<void> {
  const trustPath = process.env['WCAG_ACCEPTANCE_TRUST_PATH']?.trim();
  let acceptanceTrust: AcceptanceTrust | undefined;
  try {
    const rawTrust = jsonAt(trustPath);
    acceptanceTrust = rawTrust === undefined ? undefined : freezeAcceptanceTrust(rawTrust);
  } catch {
    // The host context below carries the typed refusal. Do not take down MCP
    // because an operator-owned trust file is malformed.
  }
  const hostAcceptanceContext = hostAcceptanceContextFromEnvironment();
  const protocol = createProtocol(undefined, {
    ...(acceptanceTrust ? { acceptanceTrust } : {}),
    ...(hostAcceptanceContext ? { hostAcceptanceContext } : {}),
  });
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
