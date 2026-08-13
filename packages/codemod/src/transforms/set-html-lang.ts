/**
 * Give the document a language. ACT `b5c3f8`, SC 3.1.1, oracle `html-has-lang`.
 *
 * Without `lang`, a screen reader pronounces the page in whatever voice it
 * happens to be set to — English text read by a German synthesiser is not
 * degraded, it is unintelligible. The fix is one attribute.
 *
 * **The value is never invented, and that is the whole design.** The backlog
 * entry offers statistical detection over the page's visible text as a last
 * resort; this transform refuses instead. Guessing a language from body copy is
 * exactly the shape PHASE3 §4 calls the fatal output — a confident fix to the
 * wrong problem — and it fails silently, because nobody reviewing a diff that
 * says `lang="en"` will question it. In a real product the language is a known,
 * already-configured value, so the signals are:
 *
 *  1. a `lang` param, which is the repo's own i18n configuration passed in by
 *     the caller;
 *  2. `xml:lang` already on this same `<html>` element — the author stated the
 *     language, in the attribute XHTML honours and HTML ignores, so nothing is
 *     being guessed by copying it across;
 *
 * and failing both, `signal-missing`. A refusal costs an escalation; a wrong
 * `lang` costs a user the page.
 *
 * An existing non-empty `lang` is never overwritten. An empty or whitespace-only
 * one is replaced, because `lang=""` is not an authored decision to preserve —
 * it is the failure the rule is reporting.
 */

import { getAttribute, removeAttribute, setAttribute } from '../html/attrs.js';
import { isUsableLanguageTag } from '../html/aria.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { rejectSectionParam, type Transform } from './kit.js';

export const setHtmlLang: Transform = (context) => {
  const scoped = rejectSectionParam(context, '<html> is the document element');
  if (scoped) return scoped;

  for (const file of context.files) {
    const html = eachOpenTag(file.text).find((t) => t.name === 'html');
    if (!html) continue;

    // Covers ACT `bf051a` as well as `b5c3f8`: a lang that names no language is
    // the defect, not an authored decision to protect. `em-US`, `i-lux` and
    // `eng` are all well-formed BCP 47 and all rejected by the oracle, so shape
    // alone is not the test — see `isUsableLanguageTag`.
    const existing = getAttribute(html.tag, 'lang');
    const stated = existing?.value !== undefined && existing.value.trim() !== '';
    if (stated && isUsableLanguageTag(existing!.value!)) {
      return refuse(
        'existing-behaviour',
        `<html> already declares lang="${existing!.value}", which names a real language. Replacing a ` +
          `stated language would be a guess overriding an author's decision, and this rule is satisfied.`,
        [file.path],
      );
    }

    const supplied = context.params['lang']?.trim();
    const inherited = getAttribute(html.tag, 'xml:lang')?.value?.trim();
    const chosen = supplied !== undefined && supplied !== '' ? supplied : inherited;
    const source =
      supplied !== undefined && supplied !== ''
        ? 'the lang param — the project’s configured language'
        : 'xml:lang already on this <html>, which HTML ignores and XHTML honours';

    if (chosen === undefined || chosen === '') {
      return refuse(
        'signal-missing',
        `<html> has no usable lang and nothing states what the language is. Pass \`lang\` (the project's ` +
          `i18n configuration) or set xml:lang. Detecting a language from the page's own text would be ` +
          `inventing the value, and a wrong lang is read aloud by the wrong synthesiser — worse than none.`,
        [file.path, `<html> tag: ${html.tag}`],
      );
    }
    // The replacement is held to the same test as the value being replaced.
    // Writing a tag the oracle rejects would swap one FAIL for another while
    // reporting a fix — and `xml:lang` is a signal, not a guarantee: `i-lux`
    // reaches here from a document that stated it.
    if (!isUsableLanguageTag(chosen)) {
      return refuse(
        'signal-missing',
        `"${chosen}" does not name a language the oracle will accept, and an invalid lang fails this rule ` +
          `exactly like a missing one. Pass \`lang\` with a valid BCP 47 tag.`,
        [file.path],
      );
    }

    // An empty `lang=""` is removed first so `setAttribute` — which never
    // overwrites, by design — has a clean tag to work on. The removal and the
    // insertion are one rewrite of one tag, so no edit overlaps another.
    const cleared = existing === undefined ? html.tag : removeAttribute(html.tag, 'lang').tag;
    const next = setAttribute(cleared, 'lang', chosen);
    if (!next.ok) {
      return refuse('attribute-conflict', `<html> still carries lang after it was cleared`, [file.path]);
    }

    const applied = applyEdits(file.text, [
      { start: html.index, end: html.index + html.tag.length, replacement: next.tag } satisfies RangeEdit,
    ]);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);

    const attributeChanges: AttributeChange[] = [
      existing?.value === undefined
        ? { path: file.path, op: 'add', name: 'lang', value: chosen, element: html.tag }
        : { path: file.path, op: 'modify', name: 'lang', value: existing.value, newValue: chosen, element: html.tag },
    ];
    return {
      ok: true,
      edits: [{ path: file.path, before: file.text, after: applied.text }],
      changes: [
        stated
          ? `set lang="${chosen}" on <html>, replacing lang="${existing!.value}" which names no language`
          : existing === undefined
          ? `set lang="${chosen}" on <html> — the document declared no language`
          : `set lang="${chosen}" on <html>, replacing an empty lang="${existing.value}"`,
      ],
      attributeChanges,
      notes: [`language taken from ${source}`],
    };
  }

  return refuse('target-not-found', 'no <html> element in the supplied files', [
    'this transform rewrites the document element, so the page’s own HTML must be in scope',
  ]);
};
