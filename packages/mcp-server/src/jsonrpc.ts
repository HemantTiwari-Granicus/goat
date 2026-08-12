/**
 * MCP over stdio: JSON-RPC 2.0, newline-framed, by hand.
 *
 * ## Why no SDK
 *
 * `@modelcontextprotocol/sdk` would work. It also pulls express, hono, cors,
 * jose, ajv and pkce-challenge into a repo that today has four runtime
 * dependencies total — an HTTP server stack and an OAuth library, none of which
 * a stdio server executes a line of. CLAUDE.md's standing position is that
 * frameworks get declined when ordinary control flow does the job ("No agent
 * framework", "No RAG"), and the job here is: read newline-delimited JSON from
 * stdin, answer five methods, write newline-delimited JSON to stdout.
 *
 * The tradeoff is stated rather than hidden: the SDK tracks spec revisions and
 * this file does not, so a future revision that changes the handshake is a small
 * edit here instead of a version bump. The surface that could change is
 * `initialize`, and it is one function.
 *
 * ## The rules that are not obvious and break hosts when broken
 *
 *  - **stdout carries protocol frames and nothing else.** A stray `console.log`
 *    corrupts the stream and the host reports a server that "fails to connect"
 *    with no further explanation. Diagnostics go to stderr, always.
 *  - **A notification gets no response.** `notifications/initialized` arrives
 *    with no `id`; replying to it is a protocol violation.
 *  - **Version negotiation echoes the client when it can.** The spec says
 *    respond with the requested version if supported, else the latest supported.
 *  - **A tool that refuses is not a tool that errored.** See `tools.ts` — this
 *    file only carries `isError` through.
 */

export type JsonRpcId = string | number;

export interface JsonRpcRequest {
  readonly jsonrpc: '2.0';
  readonly id?: JsonRpcId;
  readonly method: string;
  readonly params?: unknown;
}

export interface JsonRpcError {
  readonly code: number;
  readonly message: string;
  readonly data?: unknown;
}

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0';
  readonly id: JsonRpcId | null;
  readonly result?: unknown;
  readonly error?: JsonRpcError;
}

export const ERROR_PARSE = -32700;
export const ERROR_INVALID_REQUEST = -32600;
export const ERROR_METHOD_NOT_FOUND = -32601;
export const ERROR_INVALID_PARAMS = -32602;
export const ERROR_INTERNAL = -32603;

/** Content block. Text is the only kind these tools produce. */
export interface TextContent {
  readonly type: 'text';
  readonly text: string;
}

export interface ToolCallResult {
  readonly content: readonly TextContent[];
  /**
   * Reserved for a tool that genuinely could not run.
   *
   * A *refusal* — an out-of-catalogue key, a spec Gate 0 will not compile — is a
   * correct result and must not set this. A host renders `isError` as a failed
   * call and a model's trained reaction to a failed call is to try again with
   * different arguments, which is exactly the retry loop PHASE3 §6 forbids.
   */
  readonly isError?: boolean;
}

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  /** JSON Schema. Descriptive only — the host does not validate against it. */
  readonly inputSchema: Readonly<Record<string, unknown>>;
  handle(args: Readonly<Record<string, unknown>>): Promise<ToolCallResult> | ToolCallResult;
}

export interface ServerInfo {
  readonly name: string;
  readonly version: string;
}

/**
 * Protocol revisions this server will speak.
 *
 * Ordered newest first; `LATEST_PROTOCOL_VERSION` is what an unknown client
 * gets. Nothing in a tools-only server differs across these revisions — the
 * changes are in sampling, elicitation and task APIs, none of which this server
 * implements or needs (PHASE3 §6 rules both out).
 */
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const LATEST_PROTOCOL_VERSION = '2025-06-18';

export class McpProtocol {
  readonly #tools = new Map<string, ToolDefinition>();
  #initialized = false;
  #clientProtocolVersion: string | undefined;

  constructor(
    readonly info: ServerInfo,
    tools: readonly ToolDefinition[] = [],
  ) {
    for (const tool of tools) this.register(tool);
  }

  register(tool: ToolDefinition): void {
    if (this.#tools.has(tool.name)) {
      // Two tools under one name means one of them is unreachable, and which one
      // depends on registration order. That is a wiring bug, not a runtime state.
      throw new Error(`duplicate tool name: ${tool.name}`);
    }
    this.#tools.set(tool.name, tool);
  }

  get tools(): readonly ToolDefinition[] {
    return [...this.#tools.values()];
  }

  get initialized(): boolean {
    return this.#initialized;
  }

  get negotiatedVersion(): string | undefined {
    return this.#clientProtocolVersion;
  }

  /**
   * Handle one parsed message. Returns the response, or `null` for a
   * notification — which must produce no output at all.
   */
  async handle(message: unknown): Promise<JsonRpcResponse | null> {
    if (!isObject(message)) {
      return errorResponse(null, ERROR_INVALID_REQUEST, 'expected a JSON-RPC object');
    }
    const id = readId(message['id']);
    const method = message['method'];
    if (typeof method !== 'string') {
      return errorResponse(id, ERROR_INVALID_REQUEST, 'missing "method"');
    }
    const isNotification = id === null;
    const params = isObject(message['params']) ? message['params'] : {};

    switch (method) {
      case 'initialize': {
        const requested = typeof params['protocolVersion'] === 'string' ? params['protocolVersion'] : undefined;
        const version =
          requested && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
            ? requested
            : LATEST_PROTOCOL_VERSION;
        this.#clientProtocolVersion = version;
        return okResponse(id, {
          protocolVersion: version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: this.info,
          instructions:
            'Classification is performed by YOUR model, not by this server: wcag_classify_ticket ' +
            'returns the prompt and the key catalogue, you decide the key, and ' +
            'wcag_submit_classification validates it server-side. The three abstain:* keys are ' +
            'correct answers, not failures — a wrong key produces a confident fix to the wrong ' +
            'problem, which is the worst thing this system can do. A rejected key is terminal: ' +
            'do not resubmit a different key for the same ticket.',
        });
      }

      case 'notifications/initialized':
        this.#initialized = true;
        return null;

      case 'notifications/cancelled':
      case 'notifications/progress':
        // Nothing here is long-running enough to cancel mid-flight, and a
        // notification is never answered.
        return null;

      case 'ping':
        return okResponse(id, {});

      case 'tools/list':
        return okResponse(id, {
          tools: this.tools.map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        });

      case 'tools/call': {
        const name = params['name'];
        if (typeof name !== 'string') {
          return errorResponse(id, ERROR_INVALID_PARAMS, 'tools/call requires a string "name"');
        }
        const tool = this.#tools.get(name);
        if (!tool) {
          return errorResponse(id, ERROR_INVALID_PARAMS, `unknown tool: ${name}`, {
            available: [...this.#tools.keys()],
          });
        }
        const args = isObject(params['arguments']) ? params['arguments'] : {};
        try {
          const result = await tool.handle(args);
          return okResponse(id, result);
        } catch (err) {
          // A throw from a tool body is a bug in this server, not a refusal. It
          // is reported as a tool-level error so the model sees it, rather than
          // a JSON-RPC error, which some hosts surface as a dead connection.
          return okResponse(id, {
            content: [
              {
                type: 'text',
                text:
                  `${name} threw, which is a defect in the server rather than an answer about ` +
                  `the ticket: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
              },
            ],
            isError: true,
          } satisfies ToolCallResult);
        }
      }

      default:
        if (isNotification) return null;
        return errorResponse(id, ERROR_METHOD_NOT_FOUND, `method not found: ${method}`);
    }
  }
}

/* ------------------------------------------------------------------------- *
 * stdio framing
 * ------------------------------------------------------------------------- */

export interface ServeOptions {
  readonly input: NodeJS.ReadableStream;
  readonly output: NodeJS.WritableStream;
  /** Diagnostics. Never `output` — that stream carries protocol frames only. */
  readonly log?: (line: string) => void;
}

/**
 * Read newline-delimited JSON from `input`, write responses to `output`.
 *
 * Resolves when `input` ends. Messages are handled **in arrival order** and one
 * at a time: two `tools/call`s that both drive a browser would otherwise
 * interleave against a shared substrate, and the second call's page state would
 * decide the first one's verdict.
 */
export async function serveStdio(protocol: McpProtocol, opts: ServeOptions): Promise<void> {
  const log = opts.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  let buffer = '';
  let chain: Promise<void> = Promise.resolve();

  const write = (response: JsonRpcResponse): void => {
    opts.output.write(`${JSON.stringify(response)}\n`);
  };

  const dispatch = (line: string): void => {
    const text = line.trim();
    if (text === '') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      write(errorResponse(null, ERROR_PARSE, `invalid JSON: ${err instanceof Error ? err.message : String(err)}`));
      return;
    }
    chain = chain.then(async () => {
      try {
        if (Array.isArray(parsed)) {
          // Batches were required by the 2025-03-26 revision and removed in
          // 2025-06-18. Answering them costs four lines and makes the server
          // work with an older host.
          const responses: JsonRpcResponse[] = [];
          for (const entry of parsed) {
            const response = await protocol.handle(entry);
            if (response) responses.push(response);
          }
          if (responses.length > 0) opts.output.write(`${JSON.stringify(responses)}\n`);
          return;
        }
        const response = await protocol.handle(parsed);
        if (response) write(response);
      } catch (err) {
        log(`handler failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
        write(errorResponse(readId((parsed as Record<string, unknown> | null)?.['id']), ERROR_INTERNAL, 'internal error'));
      }
    });
  };

  await new Promise<void>((resolve, reject) => {
    opts.input.setEncoding?.('utf8');
    opts.input.on('data', (chunk: string | Buffer) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        dispatch(line);
        newline = buffer.indexOf('\n');
      }
    });
    opts.input.on('error', reject);
    opts.input.on('end', () => {
      // A final line with no trailing newline is still a message.
      if (buffer.trim() !== '') dispatch(buffer);
      buffer = '';
      chain.then(resolve, reject);
    });
  });
  await chain;
}

/* ---- helpers ---- */

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** JSON-RPC ids are strings or numbers; anything else (or absent) is a notification. */
function readId(v: unknown): JsonRpcId | null {
  return typeof v === 'string' || typeof v === 'number' ? v : null;
}

function okResponse(id: JsonRpcId | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function errorResponse(id: JsonRpcId | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}
