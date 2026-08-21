-- VoiceOver utterance capture.
--
-- Steps the VoiceOver cursor through the front Safari window one element at a
-- time and records what VoiceOver actually said at each stop. Output is a TSV
-- on stdout: step number, then the verbatim utterance.
--
-- This is the automated version of walking `voiceover-calibration.html` by hand
-- and screenshotting the caption panel. Same data, ~30 seconds instead of
-- twenty minutes, and no transcription mistakes.
--
-- PREREQUISITES (a human has to do these — they are system settings):
--   1. VoiceOver on            ⌘F5
--   2. VoiceOver Utility → General → "Allow VoiceOver to be controlled with
--      AppleScript"            VO-F8 opens the Utility
--   3. Safari frontmost, showing voiceover-calibration.html
--
-- RUN:
--   osascript packages/at-vocab/fixtures/capture.applescript > captured.tsv
--
-- WHY `last phrase` AND NOT A SCREENSHOT: `content of last phrase` is the string
-- VoiceOver actually handed to the synthesiser. It is the closest thing to
-- ground truth macOS exposes — the same class of evidence as NVDA's spy synth
-- driver, which is what NVDA's own system tests assert against.

property stepLimit : 80
property settleDelay : 0.45 -- interaction hints arrive ~0.5s after the announcement

on run
	tell application "System Events"
		if not (exists process "VoiceOver") then
			error "VoiceOver is not running. Press Command-F5, then run this again."
		end if
	end tell

	set captured to {}

	tell application "VoiceOver"
		-- Fail loudly rather than silently producing an empty file: if
		-- AppleScript control is off, every command below is a no-op and the
		-- run would otherwise look like "the page announced nothing", which is
		-- exactly the kind of confident-empty result this project keeps paying
		-- for.
		try
			set _probe to content of last phrase
		on error errMsg
			error "Cannot read VoiceOver output (" & errMsg & "). Enable VoiceOver Utility → General → 'Allow VoiceOver to be controlled with AppleScript'."
		end try

		repeat with i from 1 to stepLimit
			try
				-- Move the VoiceOver cursor one element forward. Same motion as
				-- pressing Control-Option-Right by hand.
				perform command "move right"
			on error
				exit repeat
			end try

			delay settleDelay
			set spoken to ""
			try
				set spoken to content of last phrase
			end try

			if spoken is not "" then
				set end of captured to (i as text) & tab & spoken
			end if
		end repeat
	end tell

	set AppleScript's text item delimiters to linefeed
	set out to captured as text
	set AppleScript's text item delimiters to ""
	return out
end run
