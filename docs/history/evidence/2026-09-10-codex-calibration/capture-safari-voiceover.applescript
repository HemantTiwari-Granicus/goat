-- Real-reader capture for reader-control-matrix.html. It deliberately does
-- not enable any setting. Preconditions are recorded in README.md.
-- Run only with Safari frontmost and the fixture loaded:
-- osascript docs/history/evidence/2026-09-10-codex-calibration/capture-safari-voiceover.applescript
property stepLimit : 60
property settleDelay : 0.55

on run
	tell application "System Events"
		if not (exists process "VoiceOver") then error "VoiceOver is not running. Turn it on with Command-F5."
	end tell
	tell application "VoiceOver"
		try
			set _probe to content of last phrase
		on error errMsg
			error "Cannot read VoiceOver output (" & errMsg & "). In VoiceOver Utility > General, enable Allow VoiceOver to be controlled with AppleScript."
		end try
		set captured to {}
		repeat with i from 1 to stepLimit
			try
				perform command "move right"
			on error
				exit repeat
			end try
			delay settleDelay
			set spoken to content of last phrase
			if spoken is not "" then set end of captured to (i as text) & tab & spoken
		end repeat
	end tell
	set AppleScript's text item delimiters to linefeed
	set out to captured as text
	set AppleScript's text item delimiters to ""
	return out
end run
