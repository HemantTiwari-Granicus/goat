/**
 * Loading and validating a profile file.
 *
 * A malformed profile is a **typed refusal**, never a partially-populated
 * object. Half a profile produces a prompt with a blank where the test command
 * should be, and a seat handed that blank invents one.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { ProjectProfile } from './types.js';

// The same invisible-codepoint set `@wcag-bot/job-report`'s schema uses, and
// the reasoning for each of the three additions is written up there. It is
// restated rather than imported because that package does not export the
// helper, and adding a dependency on a whole schema module to reach one
// private validator would couple two packages for nothing. If the alphabet
// ever changes, both copies change — the comment is the link.
//
// Built from numeric code points rather than literal characters: an invisible
// codepoint typed into this file would be as unreviewable in a diff as the bug
// it guards against.
const EXTRA_BLANK_CODE_POINTS = [0x180e, 0x3164, 0x2800].map((cp) => String.fromCodePoint(cp)).join('');
const INVISIBLE = new RegExp(`[\\s\\p{Cf}\\p{Cc}${EXTRA_BLANK_CODE_POINTS}]`, 'gu');

/**
 * A string that is not empty, not whitespace-only, and not made entirely of
 * codepoints that render as nothing.
 *
 * `z.string().min(1)` counts characters, so `' '` passes it and a profile with
 * a blank `test` command reads as filled in. A blank command is worse than a
 * missing one: a missing field refuses, a blank field renders into a prompt as
 * an empty line and the seat invents a command.
 */
const nonBlank = z.string().refine((v) => v.replace(INVISIBLE, '').length > 0, {
  message: 'must not be empty, whitespace-only, or made only of invisible codepoints',
});

/** Repo-relative: no leading slash, no drive letter, no `..` escape. */
const repoRelative = nonBlank.refine(
  (s) => !s.startsWith('/') && !/^[A-Za-z]:/.test(s) && !s.split('/').includes('..'),
  { message: 'must be repo-relative — no absolute path, no `..`' },
);

const substrateSchema = z
  .object({
    // Required. No `.default(true)`, no `.optional()`. See SubstrateProfile.
    watchesSource: z.boolean(),
    rebuild: z.union([nonBlank, z.null()]),
  })
  .refine((s) => s.watchesSource || s.rebuild !== null, {
    message:
      'substrate.watchesSource is false, so substrate.rebuild must name the command that makes a ' +
      'source change visible in the served UI. A substrate that does not watch and does not say ' +
      'how to rebuild cannot be verified at all.',
    path: ['rebuild'],
  })
  .refine((s) => !s.watchesSource || s.rebuild === null, {
    message:
      'substrate.watchesSource is true, so substrate.rebuild must be null. Two ways to make a ' +
      'change visible is two things that can disagree.',
    path: ['rebuild'],
  });

const profileSchema = z.object({
  id: nonBlank,
  description: nonBlank,
  sourceRoots: z.array(repoRelative).min(1),
  commands: z.object({
    install: nonBlank,
    test: nonBlank,
    build: nonBlank,
  }),
  ui: z.object({
    kind: z.enum(['storybook', 'dev-server']),
    root: repoRelative,
    storiesRoot: repoRelative,
    serve: nonBlank,
    port: z.number().int().positive(),
    substrate: substrateSchema,
    /** Import specifiers that mean "the library under test", e.g. `#mosaic`. */
    libraryPrefixes: z.array(nonBlank).min(1),
  }),
});

export type ProfileDocument = z.infer<typeof profileSchema>;

export class ProfileError extends Error {
  override readonly name = 'ProfileError';
}

/** Parse and validate a profile from an already-read object. */
export function parseProfile(raw: unknown, source: string): ProjectProfile & ProfileDocument {
  const result = profileSchema.safeParse(raw);
  if (!result.success) {
    const detail = result.error.issues
      .map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new ProfileError(`${source} is not a valid project profile:\n${detail}`);
  }
  return result.data;
}

/** Read and validate a profile from a path. */
export function loadProfileFile(path: string): ProjectProfile & ProfileDocument {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new ProfileError(`cannot read profile ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ProfileError(`profile ${path} is not JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  return parseProfile(raw, path);
}

/** Where the profiles that ship with this package live. */
export const PROFILES_DIR = join(dirname(dirname(fileURLToPath(import.meta.url))), 'profiles');

/**
 * Load a profile that ships with this repository, by id.
 *
 * Onboarding a project is adding one JSON file to `profiles/` and nothing
 * else — north-star §6's "onboarding a project means writing a profile,
 * nothing more", made literal.
 */
export function loadProfile(id: string): ProjectProfile & ProfileDocument {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new ProfileError(`profile id \`${id}\` is not a safe file name (lowercase, digits, hyphens)`);
  }
  return loadProfileFile(join(PROFILES_DIR, `${id}.json`));
}
