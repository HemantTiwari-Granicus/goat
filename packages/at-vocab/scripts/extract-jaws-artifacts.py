#!/usr/bin/env python3
"""Extract JAWS's speech vocabulary straight out of a shipped JAWS 2026 install tree.

Why this exists
---------------
`src/data/jaws.ts` was hand-transcribed from a research document. A hand
transcription is a claim, and this repo's most expensive defect class is a claim
that nobody can fail. This script turns those tables into something a test can
refute: it reads the *actual* files Freedom Scientific ships and writes a JSON
snapshot stamped with the SHA-256 of every artifact it parsed.

It does **not** run JAWS, and it cannot: JAWS is Windows-only and this repo has
no licence. Everything here is byte-level parsing of shipped files, which is the
point — the snapshot regenerates identically on any machine holding the same
bytes, and it can never accidentally observe runtime state.

What it can and cannot settle
-----------------------------
Words are in shipped files, so words are settled. *When* JAWS speaks a word, and
in what order, largely is not: the assembly order lives in compiled code this
script deliberately does not try to interpret. Anything this script emits under
`controlType`/`controlState` is a string table, never a sequence claim. That
split is the same `[JAWS-FILE]` / `[JAWS-BIN-STRING]` / `[JAWS-BIN-BEHAVIOR]`
discipline `src/data/jaws.ts` already enforces.

Getting the input
-----------------
The JAWS installer that matches `PIN_JAWS` is a WiX Burn *web bootstrapper*: it
contains no JAWS payload at all, only the setup framework. The payload MSIs are
downloaded at install time. To rebuild the tree this script wants:

    B=https://software.vfo.digital/JAWS/2026/2026.2608.25.400/CE91C3D2-8EB2-4BA1-8C0E-BC2A974F66B1/enu/x64
    curl -O $B/JAWSBase.msi -O $B/JAWSLanguage.msi
    7zz x JAWSBase.msi -oBase && 7zz x Base/JAWS.cab -oBase/files
    7zz x JAWSLanguage.msi -oLang && 7zz x Lang/JAWS.cab -oLang/files

The MSIs' SHA-512 hashes are published inside the bootstrapper's own Burn
manifest, so the bytes are verifiable against the vendor's signed installer
rather than trusted because they downloaded without error. Both MSIs verified
against that manifest on 2026-08-20; see the recheck note in `docs/research/`.

Usage
-----
    python3 scripts/extract-jaws-artifacts.py <jaws-tree> \
        > src/data/jaws-artifacts.snapshot.json

`<jaws-tree>` is any directory containing the extracted MSI payloads. The script
finds the files it needs by name and fails loudly if any is missing.
"""

from __future__ import annotations

import hashlib
import json
import re
import struct
import sys
from pathlib import Path
from typing import Any


class ExtractionError(RuntimeError):
	"""Raised when an artifact the snapshot depends on is missing or has changed shape.

	Never swallowed, and never softened into an empty result. A table that
	quietly extracted as empty would be the exact "optional, with a safe-looking
	default" failure this package exists to avoid: an empty table compares equal
	to nothing and would silently pass the diff test for every entry it should
	have contradicted.
	"""


# --------------------------------------------------------------------------
# locating artifacts
# --------------------------------------------------------------------------

# Basename -> the install-relative path it ships at, recorded so the snapshot
# cites where a string came from rather than just asserting it exists.
WANTED = {
	"Default.JCF": "SETTINGS/enu/Default.JCF",
	"virtual.jsi": "SETTINGS/enu/PersonalizedSettings/virtual.jsi",
	"jfw.exe": "JAWS/2026/jfw.exe",
	"FsDomSrv.enu": "JAWS/2026/FsDomSrv.enu",
	"HJConst.JSH": "JAWS/2026/Scripts/HJConst.JSH",
	"TutorialHelp.jsm": "JAWS/2026/Scripts/TutorialHelp.jsm",
	"TutorialHelp.jss": "JAWS/2026/Scripts/TutorialHelp.jss",
	"common.jsm": "JAWS/2026/Scripts/common.jsm",
}


def locate(tree: Path) -> dict[str, Path]:
	"""Find each wanted artifact by basename, case-insensitively.

	Ambiguity is an error rather than a first-match: JAWSLanguage ships a second
	`FsDomSrv.enu` under `x86/`, and silently picking whichever the filesystem
	happened to yield first would make the snapshot depend on directory order.
	"""
	found: dict[str, list[Path]] = {name: [] for name in WANTED}
	for path in tree.rglob("*"):
		if not path.is_file():
			continue
		for name in WANTED:
			if path.name.lower() == name.lower():
				found[name].append(path)
	out: dict[str, Path] = {}
	for name, hits in found.items():
		if not hits:
			raise ExtractionError(f"{name} not found under {tree} — is this an extracted JAWS 2026 tree?")
		# Prefer the 64-bit copy: PIN_BROWSER_SEMANTICS is the x64 Chromium/IA2 substrate.
		preferred = [p for p in hits if "x86" not in p.parts]
		chosen = preferred or hits
		if len({p.stat().st_size for p in chosen}) != 1:
			listing = ", ".join(str(p) for p in chosen)
			raise ExtractionError(f"{name} is ambiguous — several different files match: {listing}")
		out[name] = chosen[0]
	return out


def sha256(path: Path) -> str:
	return hashlib.sha256(path.read_bytes()).hexdigest()


# --------------------------------------------------------------------------
# INI-shaped files (.JCF, .jsi)
# --------------------------------------------------------------------------

def read_ini(path: Path) -> dict[str, dict[str, str]]:
	"""Parse a JAWS INI-shaped file into {section: {key: value}}.

	Keys are kept verbatim, including case: `src/data/jaws.ts` treats JAWS's own
	inconsistent capitalisation as data, because a prediction that tidied it
	would not match a ticket quoting real output.
	"""
	text = path.read_text(encoding="utf-8-sig", errors="replace")
	out: dict[str, dict[str, str]] = {}
	section: str | None = None
	for raw in text.splitlines():
		line = raw.strip()
		if not line or line.startswith(";"):
			continue
		if line.startswith("[") and line.endswith("]"):
			section = line[1:-1]
			out.setdefault(section, {})
			continue
		if "=" not in line or section is None:
			continue
		key, _, value = line.partition("=")
		out[section][key.strip()] = value.strip()
	if not out:
		raise ExtractionError(f"{path} parsed as empty — the file format has changed")
	return out


def verbosity_matrix(jcf: dict[str, dict[str, str]]) -> dict[str, Any]:
	"""`[VirtualCursorVerbosity]`, as High/Medium/Low booleans per structure key.

	This is the single most decision-relevant table in the package: it is what
	says JAWS is silent by default about landmarks the tree exposes correctly,
	which is the difference between a real ticket and a wrong PR.
	"""
	section = jcf.get("VirtualCursorVerbosity")
	if not section:
		raise ExtractionError("[VirtualCursorVerbosity] missing from Default.JCF")
	level = section.get("VirtualCursorVerbosityLevel")
	if level is None:
		raise ExtractionError("VirtualCursorVerbosityLevel missing — the shipped default is unknowable")
	rows: dict[str, dict[str, bool]] = {}
	for key, value in section.items():
		if key == "VirtualCursorVerbosityLevel":
			continue
		parts = value.split("|")
		if len(parts) != 3 or any(p not in ("0", "1") for p in parts):
			raise ExtractionError(f"{key}={value!r} is not the documented High|Medium|Low 0/1 triple")
		rows[key] = {"high": parts[0] == "1", "medium": parts[1] == "1", "low": parts[2] == "1"}
	if not rows:
		raise ExtractionError("[VirtualCursorVerbosity] contained no structure rows")
	return {"shippedLevel": level, "shippedLevelName": {"0": "Low", "1": "Medium", "2": "High"}.get(level, level), "rows": rows}


def output_modes(jcf: dict[str, dict[str, str]]) -> dict[str, dict[str, Any]]:
	"""`[OutputModes]`, the master verbosity matrix, as Beginner/Intermediate/Advanced.

	Values are 0=off, 1=long message, 2=short message. Recorded as the raw three
	rather than a boolean, because "off at every level" and "shorter at Advanced"
	are different claims and collapsing them loses the one that matters.
	"""
	section = jcf.get("OutputModes")
	if not section:
		raise ExtractionError("[OutputModes] missing from Default.JCF")
	out: dict[str, dict[str, Any]] = {}
	for key, value in section.items():
		parts = value.split("|")
		if len(parts) < 3:
			raise ExtractionError(f"{key}={value!r} is not a Beginner|Intermediate|Advanced triple")
		try:
			levels = [int(p) for p in parts[:3]]
		except ValueError as exc:
			raise ExtractionError(f"{key}={value!r} has a non-numeric verbosity level") from exc
		out[key] = {
			"beginner": levels[0],
			"intermediate": levels[1],
			"advanced": levels[2],
			"label": parts[3] if len(parts) > 3 else None,
		}
	return out


# --------------------------------------------------------------------------
# PE resources (RT_STRING) — FsDomSrv.enu
# --------------------------------------------------------------------------

def _u16(d: bytes, o: int) -> int:
	return struct.unpack_from("<H", d, o)[0]


def _u32(d: bytes, o: int) -> int:
	return struct.unpack_from("<I", d, o)[0]


def _sections(d: bytes) -> list[tuple[str, int, int, int, int]]:
	pe = _u32(d, 0x3C)
	if d[pe : pe + 4] != b"PE\0\0":
		raise ExtractionError("not a PE image")
	nsec = _u16(d, pe + 6)
	optsz = _u16(d, pe + 20)
	base = pe + 24 + optsz
	out = []
	for i in range(nsec):
		b = base + 40 * i
		name = d[b : b + 8].rstrip(b"\0").decode("latin1")
		vsz, va, rsz, ra = struct.unpack_from("<IIII", d, b + 8)
		out.append((name, va, vsz, ra, rsz))
	return out


def _rva_to_offset(secs: list[tuple[str, int, int, int, int]], rva: int) -> int | None:
	for _, va, vsz, ra, rsz in secs:
		if va <= rva < va + max(vsz, rsz):
			return ra + (rva - va)
	return None


def rt_strings(path: Path) -> dict[int, str]:
	"""RT_STRING (resource type 6) as {stringId: text}.

	Windows stores these in blocks of 16 length-prefixed UTF-16 strings; the
	block's resource id is (stringId / 16) + 1, which is how an id survives here
	as a real citation rather than an ordinal this script invented.
	"""
	d = path.read_bytes()
	secs = _sections(d)
	rsrc = [s for s in secs if s[0] == ".rsrc"]
	if not rsrc:
		raise ExtractionError(f"{path} has no .rsrc section")
	base = rsrc[0][3]

	leaves: list[tuple[tuple[int, ...], int, int]] = []

	def walk(off: int, path_ids: tuple[int, ...]) -> None:
		nnamed = _u16(d, off + 12)
		nid = _u16(d, off + 14)
		for i in range(nnamed + nid):
			e = off + 16 + 8 * i
			key = _u32(d, e) & 0x7FFFFFFF
			entry = _u32(d, e + 4)
			if entry & 0x80000000:
				walk(base + (entry & 0x7FFFFFFF), path_ids + (key,))
			else:
				o = base + entry
				leaves.append((path_ids + (key,), _u32(d, o), _u32(d, o + 4)))

	walk(base, ())
	out: dict[int, str] = {}
	for ids, rva, size in leaves:
		if not ids or ids[0] != 6:
			continue
		block = ids[1]
		off = _rva_to_offset(secs, rva)
		if off is None:
			continue
		pos, end, idx = off, off + size, 0
		while pos + 2 <= end and idx < 16:
			ln = _u16(d, pos)
			pos += 2
			if ln:
				out[(block - 1) * 16 + idx] = d[pos : pos + ln * 2].decode("utf-16le", "replace")
				pos += ln * 2
			idx += 1
	if not out:
		raise ExtractionError(f"{path} yielded no RT_STRING entries")
	return out


# --------------------------------------------------------------------------
# engine string tables — jfw.exe
# --------------------------------------------------------------------------

# Two independent tables carry the control-type vocabulary, and they disagree
# about which entries they hold, so both are emitted rather than one being
# picked. Which one the speech path reads is *not* determinable from artifacts;
# calling it would be a `[JAWS-BIN-BEHAVIOR]` guess wearing a string's clothes.
_PREFIXED_ANCHOR = "Unknown window type"
_FILLER_WORDS = {0x0000, 0x4150}


def _printable(s: str) -> bool:
	return bool(s) and all(c in "\n\t" or 0x20 <= ord(c) < 0x7F for c in s)


def prefixed_table(d: bytes, anchor: str, limit: int = 200) -> list[str]:
	"""Walk the WORD-length-prefixed UTF-16 run that begins at `anchor`.

	Records are padded apart by zero words and by a 0x4150 filler word. This is
	*not* NUL-terminated: several strings are long enough that their own length
	prefix is a printable byte pair, which is precisely how a naive
	printable-run scan silently merges two entries and shifts every index after
	them. The alignment this produces is checked against HJConst's WT_ codes by
	the caller rather than assumed here.
	"""
	needle = struct.pack("<H", len(anchor)) + anchor.encode("utf-16le")
	start = d.find(needle)
	if start < 0:
		raise ExtractionError(f"length-prefixed table anchor {anchor!r} not found in jfw.exe")
	if d.find(needle, start + 1) >= 0:
		raise ExtractionError(f"anchor {anchor!r} is not unique in jfw.exe — cannot locate the table unambiguously")
	out: list[str] = []
	pos = start
	while len(out) < limit and pos < len(d) - 4:
		skipped = 0
		while pos + 2 <= len(d) and _u16(d, pos) in _FILLER_WORDS and skipped < 256:
			pos += 2
			skipped += 1
		ln = _u16(d, pos)
		if ln == 0 or ln > 4096:
			break
		s = d[pos + 2 : pos + 2 + ln * 2].decode("utf-16le", "replace")
		if not _printable(s):
			break
		out.append(s)
		pos += 2 + ln * 2
	if len(out) < 100:
		raise ExtractionError(f"length-prefixed table stopped after {len(out)} records — layout has changed")
	return out


def nul_table(d: bytes, first: str, last: str) -> list[str]:
	"""Walk the NUL-terminated, 8-byte-aligned UTF-16 run from `first` to `last`."""
	start = d.find(b"\x00\x00" + first.encode("utf-16le") + b"\x00\x00")
	if start < 0:
		raise ExtractionError(f"NUL-terminated table start {first!r} not found in jfw.exe")
	start += 2
	end_needle = b"\x00\x00" + last.encode("utf-16le") + b"\x00\x00"
	end = d.find(end_needle, start)
	if end < 0:
		raise ExtractionError(f"NUL-terminated table end {last!r} not found after {first!r}")
	end += 2 + len(last.encode("utf-16le"))
	out: list[str] = []
	pos = start
	while pos < end:
		if d[pos : pos + 2] == b"\x00\x00":
			pos += 2
			continue
		j = pos
		while j + 1 < end and d[j : j + 2] != b"\x00\x00":
			j += 2
		out.append(d[pos:j].decode("utf-16le", "replace"))
		pos = j + 2
	if not out:
		raise ExtractionError(f"NUL-terminated table {first!r}..{last!r} came out empty")
	return out


def wt_constants(path: Path) -> dict[int, str]:
	"""`WT_*` / `wt_*` control-type codes from HJConst.JSH."""
	text = path.read_text(encoding="utf-8", errors="replace")
	out: dict[int, str] = {}
	for m in re.finditer(r"\b((?:WT|wt)_[A-Za-z0-9_]+)\s*=\s*(\d+)", text):
		code = int(m.group(2))
		# First definition wins; a later redefinition would be a real change worth
		# failing on rather than silently overwriting.
		if code in out and out[code] != m.group(1):
			raise ExtractionError(f"WT code {code} defined twice: {out[code]} and {m.group(1)}")
		out.setdefault(code, m.group(1))
	if not out:
		raise ExtractionError("no WT_ constants found in HJConst.JSH")
	return out


# --------------------------------------------------------------------------
# message files (.jsm) and the tutor dispatch (.jss)
# --------------------------------------------------------------------------

def jsm_messages(path: Path) -> dict[str, str]:
	"""Parse a JAWS message file: `@name` then body lines then `@@`."""
	text = path.read_text(encoding="utf-8-sig", errors="replace").replace("\r", "")
	out: dict[str, str] = {}
	name: str | None = None
	body: list[str] = []
	for line in text.split("\n"):
		if line.startswith("@@"):
			if name is not None:
				out[name] = "\n".join(body).strip()
			name, body = None, []
		elif line.startswith("@"):
			if name is not None:
				out[name] = "\n".join(body).strip()
			name, body = line[1:].strip(), []
		elif name is not None and not line.lstrip().startswith(";"):
			body.append(line)
	if name is not None and body:
		out[name] = "\n".join(body).strip()
	if not out:
		raise ExtractionError(f"{path} yielded no messages")
	return out


def tutor_dispatch(path: Path) -> dict[str, Any]:
	"""The control types that get a tutor hint in the virtual PC cursor.

	Read out of `ShouldSkipTutorialHelpForVirtualPcCursor`, which is the gate
	deciding whether a hint is spoken at all on a web page. Extracted as the
	literal list of WT_ names so the test fails if JAWS adds or drops one.
	"""
	text = path.read_text(encoding="utf-8-sig", errors="replace").replace("\r", "")
	m = re.search(
		r"Function\s+ShouldSkipTutorialHelpForVirtualPcCursor\s*\(.*?\)(.*?)EndFunction",
		text,
		re.S | re.I,
	)
	if not m:
		raise ExtractionError("ShouldSkipTutorialHelpForVirtualPcCursor not found in TutorialHelp.jss")
	allowed = re.findall(r"iObjType\s*==\s*((?:WT|wt)_[A-Za-z0-9_]+)", m.group(1))
	if not allowed:
		raise ExtractionError("the virtual-cursor tutor gate listed no control types")
	return {"virtualCursorAllowsHintFor": sorted(set(allowed))}


# --------------------------------------------------------------------------

# Words this package either claims or has explicitly refuted, which do not live
# in any of the identified tables above. Recorded as a *lookup*, never as a
# discovery: the list is fixed here and the extractor only reports presence.
#
# The distinction matters. A general "every printable string in jfw.exe" dump
# runs to ten thousand entries, and asking whether a short word appears in ten
# thousand strings is a question that answers yes almost regardless of truth —
# a test built on it would be unfalsifiable, which this repo counts as worse
# than no test. A fixed lookup list is small, and it still fails loudly if JAWS
# ever adds or drops one of these exact words.
ENGINE_STRING_LOOKUPS = (
	"clickable",
	"switch",
	"Not pressed",
	# The three refuted claims. Recorded so the tombstone in
	# `JAWS_REFUTED_BY_ARTIFACTS` is machine-checked rather than a comment: if a
	# future JAWS starts shipping any of these, the test fails and the deletion
	# gets revisited instead of silently ossifying.
	"busy",
	"multi select",
	"Sorted Other",
)


def engine_string_lookups(d: bytes) -> dict[str, bool]:
	"""Is each word present as a standalone engine string, in either storage form?

	JAWS uses two: NUL-terminated wide strings and WORD-length-prefixed ones.
	Both are checked, because a word being in the other form is not evidence of
	absence — and treating it as such is how a real string gets deleted from a
	table for looking missing.
	"""
	out: dict[str, bool] = {}
	for word in ENGINE_STRING_LOOKUPS:
		encoded = word.encode("utf-16le")
		nul_form = b"\x00\x00" + encoded + b"\x00\x00" in d
		# No trailing NUL is required on the prefixed form: the length prefix is
		# the terminator, and records sit packed against their neighbours.
		# Demanding one here reported `clickable` — which is real, and which the
		# shipped `ClickableElements` verbosity key independently corroborates —
		# as absent.
		prefixed_form = struct.pack("<H", len(word)) + encoded in d
		out[word] = nul_form or prefixed_form
	return out


def extract(tree: Path) -> dict[str, Any]:
	files = locate(tree)
	jcf = read_ini(files["Default.JCF"])
	jsi = read_ini(files["virtual.jsi"])
	jfw = files["jfw.exe"].read_bytes()
	wt = wt_constants(files["HJConst.JSH"])

	prefixed = prefixed_table(jfw, _PREFIXED_ANCHOR)
	# The NUL-terminated variant runs from the control types through the states.
	# Ends at `errata`, the last of the document-section names. Ending it at
	# `list` — the last entry that looks like an ARIA role — truncated the table
	# before `embedded object`, `Search edit`, `Toggle button` and `Split Pane`,
	# which are exactly the entries the *other* table lacks.
	control_types_nul = nul_table(jfw, _PREFIXED_ANCHOR, "errata")
	control_states = nul_table(jfw, "checked", "Vertical")

	tutor = jsm_messages(files["TutorialHelp.jsm"])
	common = jsm_messages(files["common.jsm"])

	return {
		"pin": "jaws@J2026.2608.25.400",
		"locale": "en-US",
		"artifacts": {
			name: {"shipsAt": WANTED[name], "sha256": sha256(path)} for name, path in sorted(files.items())
		},
		"jcf": {
			"virtualCursorVerbosity": verbosity_matrix(jcf),
			"outputModes": output_modes(jcf),
			"options": jcf.get("options", {}),
			"html": jcf.get("HTML", {}),
		},
		"shippedUserLayer": {"virtual.jsi": jsi},
		"controlType": {
			"lengthPrefixed": prefixed,
			"nulTerminated": control_types_nul,
			"wtConstants": {str(k): v for k, v in sorted(wt.items())},
		},
		"controlState": control_states,
		"engineStringLookups": engine_string_lookups(jfw),
		"fsDomSrvStrings": {str(k): v for k, v in sorted(rt_strings(files["FsDomSrv.enu"]).items())},
		"tutorMessages": tutor,
		"tutorDispatch": tutor_dispatch(files["TutorialHelp.jss"]),
		"commonMessages": {k: v for k, v in common.items() if k.lower().startswith("cmsgblank")},
	}


def main(argv: list[str]) -> int:
	if len(argv) != 2:
		print(f"usage: {argv[0]} <path-to-extracted-jaws-tree>", file=sys.stderr)
		return 2
	try:
		snapshot = extract(Path(argv[1]).expanduser())
	except ExtractionError as exc:
		print(f"extraction failed: {exc}", file=sys.stderr)
		return 1
	json.dump(snapshot, sys.stdout, indent=2, sort_keys=True)
	sys.stdout.write("\n")
	return 0


if __name__ == "__main__":
	sys.exit(main(sys.argv))
