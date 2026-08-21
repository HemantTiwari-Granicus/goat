import { digestOf, type Observation, type ObservationSignal, type ObservationSurface, type SurfaceSnapshot, type WatchSource } from '../src/observation.js';
import type { JournalStore, WatchJournal } from '../src/journal.js';
import type { TicketGateway } from '../src/gateway.js';
import { CampaignHaltedError, type TicketState } from '@wcag-bot/driver';

export function obs(partial: {
  surface?: ObservationSurface;
  id: string;
  author?: string;
  signal?: ObservationSignal | null;
  body?: string;
  digest?: string;
}): Observation {
  const body = partial.body ?? '';
  return {
    surface: partial.surface ?? 'pr',
    id: partial.id,
    at: '2026-08-21T00:00:00.000Z',
    author: partial.author ?? 'reviewer',
    signal: partial.signal ?? null,
    body,
    digest: partial.digest ?? digestOf(body),
  };
}

export function snapshot(surface: ObservationSurface, observations: readonly Observation[]): SurfaceSnapshot {
  return { surface, observations };
}

/** A source that returns whatever it is handed, and records how often it was read. */
export function fakeSource(surface: ObservationSurface, observations: Observation[]): WatchSource & { reads: number; set(next: Observation[]): void } {
  const box = { current: observations, reads: 0 };
  return {
    surface,
    async snapshot() {
      box.reads += 1;
      return { surface, observations: box.current };
    },
    get reads() {
      return box.reads;
    },
    set(next: Observation[]) {
      box.current = next;
    },
  };
}

export function memoryStore(): JournalStore & { raw: unknown | null; writes: number } {
  const box: { raw: unknown | null; writes: number } = { raw: null, writes: 0 };
  return {
    async read() {
      return box.raw;
    },
    async write(_key: string, journal: WatchJournal) {
      box.writes += 1;
      box.raw = JSON.parse(JSON.stringify(journal)) as unknown;
    },
    get raw() {
      return box.raw;
    },
    get writes() {
      return box.writes;
    },
  };
}

export interface GatewayCall {
  readonly method: string;
  readonly args: readonly unknown[];
}

/** Records every call. `throwOn` makes one method refuse, so the refusal path is exercised. */
export function fakeGateway(
  state: TicketState,
  options: { throwOn?: string; error?: Error } = {},
): TicketGateway & { calls: GatewayCall[] } {
  const calls: GatewayCall[] = [];
  const record = (method: string, ...args: unknown[]): void => {
    calls.push({ method, args });
    if (options.throwOn === method) throw options.error ?? new Error(`refused: ${method}`);
  };
  let halted: CampaignHaltedError | null = null;
  return {
    calls,
    async assertRunnable() {
      if (halted !== null) throw halted;
    },
    async currentState() {
      return state;
    },
    async prCommentRework() {
      record('prCommentRework');
    },
    async qeFailsRework() {
      record('qeFailsRework');
    },
    async humanApproves() {
      record('humanApproves');
    },
    async humanRejects(label: string) {
      record('humanRejects', label);
    },
    async qePasses() {
      record('qePasses');
    },
    async recordHumanFalsePass(detectedBy, finding): Promise<never> {
      calls.push({ method: 'recordHumanFalsePass', args: [detectedBy, finding] });
      // The real one never returns: it persists a halt record and throws this
      // exact error. A fake that threw a plain Error would let the watcher's
      // halt handling pass a test the real driver would fail.
      if (options.throwOn === 'recordHumanFalsePass') throw options.error ?? new Error('halt could not be written');
      // The real one persists the halt BEFORE throwing, so every later entry
      // point refuses from the latch. A fake that only threw would let the
      // watcher pass a test the real driver fails.
      halted = new CampaignHaltedError('2026-08-21T12:00:00.000Z', String(finding), `detectedBy=${detectedBy}`);
      throw halted;
    },
  };
}

export const NOW = (): Date => new Date('2026-08-21T12:00:00.000Z');
