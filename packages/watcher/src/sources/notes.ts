import { promises as fs } from 'node:fs';
import path from 'node:path';
import { SourceUnavailableError } from '../errors.js';
import { digestOf, observationId, type Observation, type SurfaceSnapshot, type WatchSource } from '../observation.js';

/**
 * The Phase-A parity channel — TICKET-CALIBRATION §3a: *"the clone has no real
 * PR thread, so Phase-A rework requests arrive as comment-shaped notes from Shri
 * and run the identical loop."*
 *
 * A note is one file in a directory. The point of the channel is that it is
 * *identical* downstream: a note becomes an `Observation` with the same shape a
 * GitHub review produces, so the decision logic, the caps, the journal and the
 * stop-the-line path are the same code on both phases. GATE A's requirement that
 * the rework loop be demonstrated at least once is therefore a demonstration of
 * the loop that will run in Phase B, not of a stand-in for it.
 *
 * Notes carry their meaning in a `wcag-bot:` directive line, because a plain
 * text file has no review-state field to read.
 */

export interface NotesSourceConfig {
  /** One directory per ticket, or one shared directory — `ticketKey` scopes the filenames either way. */
  readonly dir: string;
  /** Who wrote the notes, recorded as the observation author. */
  readonly author: string;
  /** Extensions treated as notes. Anything else in the directory is ignored. */
  readonly extensions?: readonly string[];
}

const DEFAULT_EXTENSIONS: readonly string[] = ['.md', '.txt'];

/**
 * A note belongs to a ticket when its filename starts with the ticket key.
 * `MOS-1850-focus-order.md` is a note on MOS-1850; `notes.md` is a note on
 * nothing and is skipped rather than applied to whichever ticket polls first.
 */
function belongsTo(fileName: string, ticketKey: string): boolean {
  return fileName.toUpperCase().startsWith(`${ticketKey.toUpperCase()}`);
}

export function createNotesSource(config: NotesSourceConfig): WatchSource {
  const extensions = config.extensions ?? DEFAULT_EXTENSIONS;

  return {
    surface: 'notes',
    async snapshot(ticketKey: string): Promise<SurfaceSnapshot> {
      let names: string[];
      try {
        names = await fs.readdir(config.dir);
      } catch (err) {
        // A missing notes directory is unreadable, not empty. Returning an empty
        // snapshot here would let a mistyped path look exactly like a ticket
        // nobody has commented on — and in Phase A this is the only surface, so
        // the whole watcher would report "quiet" while seeing nothing at all.
        throw new SourceUnavailableError('notes', `cannot read ${config.dir}: ${err instanceof Error ? err.message : String(err)}`);
      }

      const observations: Observation[] = [];
      for (const name of names.sort()) {
        if (!extensions.includes(path.extname(name).toLowerCase())) continue;
        if (!belongsTo(name, ticketKey)) continue;
        const body = await fs.readFile(path.join(config.dir, name), 'utf8');
        observations.push({
          surface: 'notes',
          // Keyed on the filename alone. The content is deliberately NOT part of
          // the id: a note edited after the watcher acted on it must register as
          // *that note, changed* — which parks — rather than as a second note,
          // which would spend another rework round on a typo fix.
          id: observationId('notes', name),
          at: '',
          author: config.author,
          signal: null,
          body,
          digest: digestOf(body),
        });
      }
      return { surface: 'notes', observations };
    },
  };
}
