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

on observe(actionName)
 tell application "VoiceOver"
  set phraseText to content of last phrase
  set cursorText to text under cursor of vo cursor
  set cursorBounds to bounds of vo cursor
 end tell
 return "{\"action\":" & my jsonString(actionName) & ",\"phrase\":" & my jsonString(phraseText) & ",\"cursor\":" & my jsonString(cursorText) & ",\"bounds\":" & my jsonBounds(cursorBounds) & "}"
end observe
on run argv
 set expectedURL to item 1 of argv
 tell application "Safari"
  activate
  set URL of front document to expectedURL
 end tell
 delay 3
 tell application "Safari" to set measuredURL to URL of front document
 if measuredURL is not expectedURL then error "Unexpected Safari URL: " & measuredURL
 set samples to my observe("loaded")
 repeat with actionName in items 2 thru -1 of argv
  set actionName to actionName as text
  tell application "VoiceOver"
   if actionName is "interact" then
    tell vo cursor to move into item
   else if actionName is "first" then
    tell vo cursor to move to first item
   else if actionName is "right" then
    tell commander to perform command "move right"
   else if actionName is "left" then
    tell commander to perform command "move left"
   else if actionName is "activate" then
    tell vo cursor to perform action
   else if actionName is "escape" then
    tell application "System Events" to key code 53
   else if actionName is "tab" then
    tell application "System Events" to key code 48
   else if actionName is "enter" then
    tell application "System Events" to key code 36
   else
    error "Unsupported action"
   end if
  end tell
  delay 0.7
  set samples to samples & "," & my observe(actionName)
 end repeat
 tell application "Safari" to set safariVersion to version
 tell application "VoiceOver" to set voVersion to version
 return "{\"url\":" & my jsonString(measuredURL) & ",\"safari\":" & my jsonString(safariVersion) & ",\"voiceOver\":" & my jsonString(voVersion) & ",\"samples\":[" & samples & "]}"
end run
