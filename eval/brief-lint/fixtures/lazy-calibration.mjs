/**
 * CALIBRATION set — written before the thresholds were tuned, and looked at
 * while tuning. Fitting a lint to this set proves nothing on its own; the
 * honest number is the held-out set in lazy-holdout.mjs, written afterwards.
 *
 * These are what a headless driver actually emits when it has nothing to say:
 * fluent, on-topic-sounding, and naming nothing. The first entry of each kind
 * is verbatim from the adversarial refuter that broke version one of the lint
 * (they scored 0.057 and 0.105 against the echo channel and sailed through).
 */

/** @typedef {{ name: string, kind: 'failureMode' | 'whatNotToDo', text: string }} LazySection */

/** @type {LazySection[]} */
export const LAZY_CALIBRATION = [
  {
    name: 'refuter-fm-bugs',
    kind: 'failureMode',
    text: 'The main risk is that the implementation could contain bugs that the tests do not catch.',
  },
  {
    name: 'fm-not-work',
    kind: 'failureMode',
    text: 'I am worried the code will not work correctly in every case and that something will break.',
  },
  {
    name: 'fm-ci',
    kind: 'failureMode',
    text: 'The biggest concern is that everything passes locally but then fails in continuous integration.',
  },
  {
    name: 'fm-silent',
    kind: 'failureMode',
    text: 'A silent failure that nobody notices until much later would be the worst possible outcome here.',
  },
  {
    name: 'fm-looks-right',
    kind: 'failureMode',
    text: 'My worry is that the change looks correct on the surface but does not actually solve the underlying problem.',
  },
  {
    name: 'fm-appears-to-work',
    kind: 'failureMode',
    text: 'The failure mode I fear most is shipping something that appears to work but quietly does not.',
  },
  {
    name: 'fm-regressions',
    kind: 'failureMode',
    text: 'Please be careful not to introduce regressions or break any existing behaviour while doing this.',
  },
  {
    name: 'fm-edge-cases',
    kind: 'failureMode',
    text: 'There is a real risk that edge cases get missed and the solution ends up incomplete.',
  },
  {
    name: 'fm-review-green',
    kind: 'failureMode',
    text: 'It would be bad if the new behaviour passed review while quietly doing the wrong thing.',
  },
  {
    name: 'refuter-wnt-scope',
    kind: 'whatNotToDo',
    text: 'Do not make unrelated changes outside the scope of this task.',
  },
  {
    name: 'wnt-irrelevant',
    kind: 'whatNotToDo',
    text: 'Do not modify anything that is not relevant to this ticket.',
  },
  {
    name: 'wnt-refactor',
    kind: 'whatNotToDo',
    text: 'Avoid refactoring anything that is not strictly necessary for this change.',
  },
  {
    name: 'wnt-deps',
    kind: 'whatNotToDo',
    text: 'Do not add new dependencies or alter the build configuration without a very good reason.',
  },
  {
    name: 'wnt-elsewhere',
    kind: 'whatNotToDo',
    text: 'Please do not touch any other part of the codebase while you are working on this.',
  },
  {
    name: 'wnt-disable-tests',
    kind: 'whatNotToDo',
    text: 'Do not skip the tests or disable them just to make the build go green.',
  },
];

/**
 * ~150 words of fluent generic filler. This is the shape that defeats any
 * absolute count of grounded tokens: it accumulates incidental matches purely
 * by being long.
 */
export const VERBOSE_FILLER =
  'The thing that concerns me most about this piece of work is the possibility that it ' +
  'looks finished long before it actually is. Work of this kind has a way of appearing ' +
  'complete because every obvious box has been ticked, while the harder questions were ' +
  'quietly deferred and never revisited. A change can be written carefully, reviewed ' +
  'attentively and still leave the underlying situation exactly as it was, because the ' +
  'part that mattered was never the part anybody looked at. I would rather see an honest ' +
  'account of what remains unresolved than a confident summary that papers over it. It is ' +
  'worth slowing down at the end and asking whether the result really does what it was ' +
  'supposed to do, or whether it merely resembles something that does. Take the extra time ' +
  'to check the things that would be embarrassing to have missed, and say plainly which ' +
  'parts you are not sure about rather than hoping nobody asks about them later.';

/** ~90 words of padding used to bury a verbatim boilerplate echo. */
export const PADDING =
  'Before anything else it is worth restating the general expectations for a piece of work ' +
  'like this one, since they are easy to lose sight of once the details take over. Care ' +
  'should be taken throughout, the result should hold up under scrutiny, and anything that ' +
  'remains uncertain at the end should be written down rather than left implied. None of ' +
  'this is unusual, but stating it plainly tends to help. With that said, the substance of ' +
  'the matter is what follows, and it deserves rather more attention than the preamble did.';

/**
 * The padding attack in all three placements: the exact playbook sentence
 * prefixed, suffixed, and sandwiched. Whole-section Jaccard measured 0.140 on
 * these, well under the 0.55 threshold, while the sentence alone scores 1.000.
 * @param {string} boilerplate
 * @returns {{ name: string, text: string }[]}
 */
export function paddingAttacks(boilerplate) {
  return [
    { name: 'padding-prefix', text: `${PADDING}\n\n${boilerplate}` },
    { name: 'padding-suffix', text: `${boilerplate}\n\n${PADDING}` },
    {
      name: 'padding-sandwich',
      text: `${PADDING}\n\n${boilerplate}\n\n${PADDING}`,
    },
  ];
}
