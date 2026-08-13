/**
 * Move focus into a region when its trigger opens it. DMSMVR-4195.
 *
 * Additive, like the roving recipe, and refused on the same grounds when the
 * behaviour is already there — a second focus-mover racing the first produces
 * whichever wins, which is not a fix.
 *
 * **Both ids must exist.** The fixture version injected the recipe without
 * checking, so a stale or mistyped id produced a listener that could never fire,
 * a clean patch, and a reported success — the transform would have "fixed" a
 * ticket by adding dead code. A codemod cannot verify that its fix works (that
 * is the oracle's job, two steps later), but it can refuse to claim a change
 * against an element that is not there.
 */

import { idAttrSource } from '../html/attrs.js';
import { locateUnique } from '../locate.js';
import { refuse } from '../types.js';
import { FOCUS_ON_OPEN_RECIPE, focusOnOpenMarker, injectBeforeLastScript } from './recipes.js';
import { pickInjectionTarget } from './apply-roving-tabindex.js';
import { isRefusal, param, type Transform } from './kit.js';

export const focusRegionOnOpen: Transform = (context) => {
  const trigger = param(context, 'trigger');
  if (isRefusal(trigger)) return trigger;
  const region = param(context, 'region');
  if (isRefusal(region)) return region;

  const triggerHost = locateUnique(
    context.files,
    new RegExp(idAttrSource(trigger.value)),
    `the trigger element #${trigger.value}`,
  );
  if (isRefusal(triggerHost)) return triggerHost;

  const regionHost = locateUnique(
    context.files,
    new RegExp(idAttrSource(region.value)),
    `the region element #${region.value}`,
  );
  if (isRefusal(regionHost)) return regionHost;

  if (context.files.some((f) => f.text.includes(focusOnOpenMarker(region.value)))) {
    return refuse(
      'no-change',
      `#${region.value} already has this recipe applied — its marker is present. A second focus-mover races ` +
        `the first, and whichever wins is not a decision this transform made.`,
      [focusOnOpenMarker(region.value)],
    );
  }

  const target = pickInjectionTarget(context.files, regionHost.file);
  if (isRefusal(target)) return target;

  const injected = injectBeforeLastScript(target.file.text, FOCUS_ON_OPEN_RECIPE(trigger.value, region.value));
  if (!injected.ok) {
    return refuse('target-not-found', `no </script> to inject into in ${target.file.path}`, [target.file.path]);
  }

  return {
    ok: true,
    edits: [{ path: target.file.path, before: target.file.text, after: injected.text }],
    changes: [`focus moves into #${region.value} when #${trigger.value} opens it`],
    attributeChanges: [],
    notes: [],
  };
};
