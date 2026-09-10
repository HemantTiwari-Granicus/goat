# Reader hardening contract for the live focus ticket

This is a bounded design note, not a reader run or a promoted vocabulary rule.

The pinned NVDA source can be read again without the original local checkout. At commit
`4c2ce75b`, `getControlFieldSpeech` uses the interaction reason when choosing whether to include
the name. It only retrieves an error message for an invalid entry; description reporting also
depends on configuration and the description's source. Hidden control fields return no speech.
These source conditions show why a flat list of expected words cannot prove that a particular
errored field was announced after submission.
[Pinned NVDA speech source](https://raw.githubusercontent.com/nvaccess/nvda/4c2ce75b/source/speech/speech.py).

The operational implications for MOS-1910 are deliberately narrower than speech prediction:

1. Bind the behavior to the exact expected invalid control and the submit action. A neighboring
   control with the right name or state cannot satisfy it.
2. Observe initial focus, activation, validation exposure and final focus in that order. Merely
   finding an error string in a later virtual-cursor walk cannot establish focus-driven output.
3. Reject focus on a wrapper or later invalid field. Preserve the target's name/invalid/error
   relationship observations for review without turning them into a recorded utterance.
4. Retain a bounded observation window and any focus escape. A transient correct focus followed
   by an observed escape does not fulfill the stable landing requirement.
5. Keep reader configuration, event reason, browser bridge and version mismatches visible.
   Deferred real VoiceOver capture remains a missing channel even if browser controls pass.

The JAWS extraction snapshots remain useful for artifact facts, but the available inventory does
not establish a new speech-path lookup. No JAWS binary behavior is promoted into verdict code.
See [the source inventory](./at-vocab-source-inventory.md) and the existing checked-in
[JAWS recheck](../../../research/jaws-artifacts-recheck-2026-08-20.md).

The dedicated focus gate implements the observable prerequisite for this ticket. Broader
subject-bound focus/live/reading expectations remain in the original reliability plan (R4/R6);
they require separate source, corpus and real-observation evidence before new speech claims.
