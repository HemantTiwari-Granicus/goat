-- Captures one bounded Safari/VoiceOver observation. It never enables a
-- permission, changes a VoiceOver setting, or enumerates desktop processes
-- other than the two required applications. Run only after automated gates:
--
-- osascript eval/mosaic/native-voiceover.applescript -- <session-id> <capture-id> \
--   <sequence> <exact-url> <fixture> <candidate-commit> <build-fingerprint> \
--   <requirement-hash> <input-source> <expected-cursor-token> <action>
--
-- action is intentionally restricted to `move-right`, `press-escape`, or `read-current-item`.
-- read-current-item is emitted as cursor-readback and cannot prove natural
-- action speech. The Node launcher persists stdout as the raw artifact.

property settleDelay : 0.6
property timeoutSeconds : 8

on replaceText(theText, searchText, replacementText)
	set AppleScript's text item delimiters to searchText
	set pieces to text items of theText
	set AppleScript's text item delimiters to replacementText
	set replaced to pieces as text
	set AppleScript's text item delimiters to ""
	return replaced
end replaceText

on jsonString(theText)
	set valueText to theText as text
	set valueText to my replaceText(valueText, "\\", "\\\\")
	set valueText to my replaceText(valueText, "\"", "\\\"")
	set valueText to my replaceText(valueText, return, "\\n")
	set valueText to my replaceText(valueText, linefeed, "\\n")
	return "\"" & valueText & "\""
end jsonString

on jsonBounds(theBounds)
	if (count of theBounds) is not 4 then return "null"
	return "[" & (item 1 of theBounds as text) & "," & (item 2 of theBounds as text) & "," & (item 3 of theBounds as text) & "," & (item 4 of theBounds as text) & "]"
end jsonBounds

on isoNow()
	return do shell script "/bin/date -u +%Y-%m-%dT%H:%M:%SZ"
end isoNow

on emitReceipt(sessionId, captureId, sequenceText, pageURL, fixtureId, candidateCommit, buildFingerprint, requirementHash, inputSource, cursorToken, actionName, phaseName, beforePhrase, beforeCursorText, beforeCursorBounds, afterPhrase, afterCursorText, afterCursorBounds, errorText, osIdentity, safariIdentity, voiceOverIdentity, measuredURL)
	set json to "{\"schemaVersion\":1,\"kind\":\"native-voiceover-capture\",\"session\":{\"id\":" & my jsonString(sessionId) & "},\"identity\":{\"supplied\":{\"url\":" & my jsonString(pageURL) & ",\"fixture\":" & my jsonString(fixtureId) & ",\"candidateCommit\":" & my jsonString(candidateCommit) & ",\"buildFingerprint\":" & my jsonString(buildFingerprint) & ",\"requirementHash\":" & my jsonString(requirementHash) & ",\"inputSource\":" & my jsonString(inputSource) & "},\"measured\":{\"safariUrl\":" & my jsonString(measuredURL) & "}},\"environment\":{\"measured\":{\"os\":" & my jsonString(osIdentity) & ",\"safari\":" & my jsonString(safariIdentity) & ",\"voiceOver\":" & my jsonString(voiceOverIdentity) & "}},\"capture\":{\"id\":" & my jsonString(captureId) & ",\"sequence\":" & sequenceText & ",\"capturedAt\":" & my jsonString(my isoNow()) & ",\"phase\":" & my jsonString(phaseName) & ",\"action\":" & my jsonString(actionName) & ",\"expectedCursorToken\":" & my jsonString(cursorToken) & ",\"before\":{\"phrase\":" & my jsonString(beforePhrase) & ",\"cursorText\":" & my jsonString(beforeCursorText) & ",\"cursorBounds\":" & my jsonBounds(beforeCursorBounds) & "},\"after\":{\"phrase\":" & my jsonString(afterPhrase) & ",\"cursorText\":" & my jsonString(afterCursorText) & ",\"cursorBounds\":" & my jsonBounds(afterCursorBounds) & "}},\"error\":" & my jsonString(errorText) & "}"
	return json
end emitReceipt

on run argv
	if (count of argv) is not 12 then error "expected 12 bounded capture arguments"
	set sessionId to item 1 of argv
	set captureId to item 2 of argv
	set sequenceText to item 3 of argv
	set pageURL to item 4 of argv
	set fixtureId to item 5 of argv
	set candidateCommit to item 6 of argv
	set buildFingerprint to item 7 of argv
	set requirementHash to item 8 of argv
	set inputSource to item 9 of argv
	set cursorToken to item 10 of argv
	set actionName to item 11 of argv
	set reserved to item 12 of argv
	if reserved is not "native-voiceover-v1" then error "invalid capture protocol marker"
	if actionName is not "move-right" and actionName is not "press-escape" and actionName is not "read-current-item" then error "action must be move-right, press-escape, or read-current-item"
	set phaseName to "natural-action"
	if actionName is "read-current-item" then set phaseName to "cursor-readback"
	set beforePhrase to ""
	set beforeCursorText to ""
	set beforeCursorBounds to {0, 0, 0, 0}
	set afterPhrase to ""
	set afterCursorText to ""
	set afterCursorBounds to {0, 0, 0, 0}
	set errorText to ""
	set osIdentity to ""
	set safariIdentity to ""
	set voiceOverIdentity to ""
	set measuredURL to ""
	try
		with timeout of timeoutSeconds seconds
			tell application "System Events"
				if not (exists process "Safari") then error "Safari is not running"
				if not (exists process "VoiceOver") then error "VoiceOver is not running"
			end tell
			tell application "Safari"
				set measuredURL to URL of front document
				if measuredURL is not pageURL then error "Safari front document does not match the selected exact URL"
				set safariIdentity to version as text
			end tell
			set osIdentity to (do shell script "/usr/bin/sw_vers -productVersion") & " (" & (do shell script "/usr/bin/sw_vers -buildVersion") & ")"
			tell application "VoiceOver"
				set voiceOverIdentity to version as text
				set beforePhrase to content of last phrase
				set beforeCursorText to text under cursor of vo cursor
				set beforeCursorBounds to bounds of vo cursor
				if actionName is "move-right" then
					-- `perform command` takes VoiceOver's documented English command
					-- name; `move right` is the same VO cursor motion as VO-Right.
					tell commander to perform command "move right"
				else if actionName is "press-escape" then
					tell application "Safari" to activate
					tell application "System Events"
						if name of first application process whose frontmost is true is not "Safari" then error "Safari is not frontmost for Escape"
						key code 53
						if name of first application process whose frontmost is true is not "Safari" then error "Safari focus changed during Escape"
					end tell
				else
					tell commander to perform command "read current item"
				end if
				delay settleDelay
				set afterPhrase to content of last phrase
				set afterCursorText to text under cursor of vo cursor
				set afterCursorBounds to bounds of vo cursor
			end tell
		end timeout
	on error errMsg
		set errorText to errMsg
	end try
	return my emitReceipt(sessionId, captureId, sequenceText, pageURL, fixtureId, candidateCommit, buildFingerprint, requirementHash, inputSource, cursorToken, actionName, phaseName, beforePhrase, beforeCursorText, beforeCursorBounds, afterPhrase, afterCursorText, afterCursorBounds, errorText, osIdentity, safariIdentity, voiceOverIdentity, measuredURL)
end run
