#!/usr/bin/env python3
"""Extract NVDA's speech vocabulary tables straight out of an NVDA source checkout.

Why this exists
---------------
`src/data/nvda.ts` was hand-transcribed from a research document. A hand
transcription is a claim, and this repo's most expensive defect class is a claim
that nobody can fail. This script turns those tables into something a test can
refute: it reads the *actual* Python NVDA ships and writes a JSON snapshot
stamped with the commit SHA it came from.

It does **not** import NVDA. NVDA's modules pull in Windows-only COM bindings, so
everything here is `ast`-level parsing of the source text. That is a feature, not
a workaround: the snapshot can be regenerated on any machine with a checkout, and
it can never accidentally observe runtime state.

Usage
-----
    python3 scripts/extract-nvda-source.py <path-to-nvda-checkout> \
        > src/data/nvda-source.snapshot.json

The checkout must be at the commit pinned in `src/pins.ts` (`PIN_NVDA`). The
script records whatever SHA it finds; the test is what enforces that the SHA
matches the pin.
"""

from __future__ import annotations

import ast
import json
import subprocess
import sys
from pathlib import Path
from typing import Any


class ExtractionError(RuntimeError):
	"""Raised when a name the snapshot depends on is missing or has changed shape.

	Never swallowed. A table that quietly extracts as empty would be the exact
	"optional, with a safe-looking default" failure this package exists to avoid:
	an empty table compares equal to nothing and would silently pass the diff
	test for every entry it should have contradicted.
	"""


def _parse(path: Path) -> ast.Module:
	if not path.is_file():
		raise ExtractionError(f"{path} does not exist — is this an NVDA checkout?")
	return ast.parse(path.read_text(encoding="utf-8"), filename=str(path))


def _assignments(tree: ast.Module) -> dict[str, ast.expr]:
	"""Top-level `name = ...` and `name: T = ...` bindings, by name."""
	out: dict[str, ast.expr] = {}
	for node in tree.body:
		if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
			if node.value is not None:
				out[node.target.id] = node.value
		elif isinstance(node, ast.Assign):
			for target in node.targets:
				if isinstance(target, ast.Name):
					out[target.id] = node.value
	return out


def _need(assigns: dict[str, ast.expr], name: str, where: str) -> ast.expr:
	if name not in assigns:
		raise ExtractionError(f"`{name}` is no longer a top-level assignment in {where}")
	return assigns[name]


def _unwrap_translation(node: ast.expr) -> str:
	"""`_("edit")` / `pgettext("aria", "banner")` -> the untranslated en-US string.

	NVDA wraps every spoken string in a gettext call. The *last* string argument
	is the message id, which is the en-US text — `pgettext` puts a disambiguating
	context in the first argument, and that context is not spoken.
	"""
	if isinstance(node, ast.Constant) and isinstance(node.value, str):
		return node.value
	if isinstance(node, ast.Call):
		func = node.func
		name = func.id if isinstance(func, ast.Name) else getattr(func, "attr", None)
		if name in ("_", "pgettext", "gettext", "ngettext"):
			strings = [a.value for a in node.args if isinstance(a, ast.Constant) and isinstance(a.value, str)]
			if strings:
				return strings[-1]
	raise ExtractionError(f"cannot read a spoken string out of {ast.dump(node)[:120]}")


def _member_name(node: ast.expr) -> str:
	"""`controlTypes.Role.CHECKBOX` / `Role.CHECKBOX` / `State.ON` -> `CHECKBOX` / `ON`."""
	if isinstance(node, ast.Attribute):
		return node.attr
	raise ExtractionError(f"expected an enum member reference, got {ast.dump(node)[:120]}")


def _enum_value(node: ast.expr) -> int | None:
	"""`0` -> 0, and `setBit(5)` -> 32.

	`Role` numbers its members literally; `State` is a bit field and writes
	`setBit(n)`. Both are needed, because the member *names* are the join key
	between NVDA's tables and this package's role/state tokens.
	"""
	if isinstance(node, ast.Constant) and isinstance(node.value, int):
		return node.value
	if (
		isinstance(node, ast.Call)
		and isinstance(node.func, ast.Name)
		and node.func.id == "setBit"
		and len(node.args) == 1
		and isinstance(node.args[0], ast.Constant)
		and isinstance(node.args[0].value, int)
	):
		return 0x1 << node.args[0].value
	return None


def _enum_members(tree: ast.Module, class_name: str, where: str) -> dict[str, int]:
	"""`class Role(...): UNKNOWN = 0` -> {"UNKNOWN": 0}."""
	for node in tree.body:
		if isinstance(node, ast.ClassDef) and node.name == class_name:
			members: dict[str, int] = {}
			for stmt in node.body:
				if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1:
					target = stmt.targets[0]
					if isinstance(target, ast.Name):
						value = _enum_value(stmt.value)
						if value is not None:
							members[target.id] = value
			if not members:
				raise ExtractionError(f"class {class_name} in {where} has no readable members")
			return members
	raise ExtractionError(f"no class {class_name} in {where}")


def _labels(node: ast.expr, where: str, what: str) -> dict[str, str]:
	"""`{Role.LINK: _("link"), ...}` -> {"LINK": "link"}."""
	if not isinstance(node, ast.Dict):
		raise ExtractionError(f"{what} in {where} is no longer a dict literal")
	out: dict[str, str] = {}
	for key, value in zip(node.keys, node.values):
		if key is None:
			raise ExtractionError(f"{what} in {where} uses dict unpacking, which this reader cannot follow")
		out[_member_name(key)] = _unwrap_translation(value)
	if not out:
		raise ExtractionError(f"{what} in {where} extracted empty")
	return out


def _str_dict(node: ast.expr, where: str, what: str, value_is_member: bool) -> dict[str, str]:
	"""`{"banner": pgettext("aria", "banner")}` or `{"true": State.HASPOPUP}`."""
	if not isinstance(node, ast.Dict):
		raise ExtractionError(f"{what} in {where} is no longer a dict literal")
	out: dict[str, str] = {}
	for key, value in zip(node.keys, node.values):
		if not (isinstance(key, ast.Constant) and isinstance(key.value, str)):
			raise ExtractionError(f"{what} in {where} has a non-string key")
		out[key.value] = _member_name(value) if value_is_member else _unwrap_translation(value)
	if not out:
		raise ExtractionError(f"{what} in {where} extracted empty")
	return out


def _member_set(node: ast.expr, where: str, what: str) -> list[str]:
	"""`{Role.PANE, Role.FRAME}` -> ["FRAME", "PANE"] (sorted, so diffs are stable)."""
	if not isinstance(node, ast.Set):
		raise ExtractionError(f"{what} in {where} is no longer a set literal")
	members = sorted(_member_name(e) for e in node.elts)
	if not members:
		raise ExtractionError(f"{what} in {where} extracted empty")
	return members


def _line_span(tree: ast.Module, name: str, where: str) -> str:
	"""The `path:first-last` span of a top-level binding, for citation checking.

	`src/data/nvda.ts` cites line numbers. Line numbers are version-fragile by
	design — that is the point of pinning a SHA — so the snapshot carries the
	real spans and the test compares the citation against them.
	"""
	for node in tree.body:
		target_name = None
		if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
			target_name = node.target.id
		elif isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
			target_name = node.targets[0].id
		if target_name == name:
			return f"{where}:{node.lineno}-{node.end_lineno}"
	raise ExtractionError(f"no top-level binding `{name}` in {where}")


# The config keys whose *default* decides whether a property is spoken at the
# shipped profile. A default is the whole claim here: `reportMultiSelect=false`
# means NVDA never says "multi-select" until the user changes a setting, so a
# ticket demanding it cannot be satisfied by editing the page.
_CONFIG_KEYS = (
	"reportMultiSelect",
	"reportTooltips",
	"maxLineLength",
	"useScreenLayout",
	"fontAttributeReporting",
	"reportEmphasis",
	"reportHighlight",
	"includeLayoutTables",
	"reportLinkType",
	"reportLandmarks",
	"reportArticles",
	"reportFigures",
	"reportClickable",
)


def _config_defaults(path: Path) -> dict[str, str]:
	"""Read `key = boolean(default=false)` out of the configobj spec.

	`configSpec.py` is a configobj spec held in a string, not Python data, so
	this is deliberate text scraping rather than an AST walk.
	"""
	if not path.is_file():
		raise ExtractionError(f"{path} does not exist")
	found: dict[str, str] = {}
	for raw in path.read_text(encoding="utf-8").splitlines():
		line = raw.strip()
		for key in _CONFIG_KEYS:
			if line.startswith(f"{key} ") and "default=" in line:
				default = line.split("default=", 1)[1].rstrip(") ").strip()
				# configobj accepts True/true/False/false interchangeably; normalise
				# so the snapshot does not churn on a casing change upstream.
				found[key] = default.lower() if default.lower() in ("true", "false") else default
	missing = [k for k in _CONFIG_KEYS if k not in found]
	if missing:
		raise ExtractionError(f"config defaults not found in configSpec.py: {', '.join(missing)}")
	return found


def _role_conditions(path: Path, name: str) -> list[dict[str, Any]]:
	"""Every `role in (...)` / `role not in (...)` test in a function, with what it guards.

	`processAndLabelStates.py` encodes its rules as control flow, so the role
	sets this package mirrors are tuples buried inside `if` conditions. Storing
	only the function text (see `_function_source`) proved too weak: a mutation
	that put `Role.TAB` back into the selectable set survived, because a
	substring check cannot notice an *added* member.

	So each `if` is reduced to a record of (the role tuples it tests, whether the
	test was negated, and the `State` members its body touches). The body states
	are the join key — they are what let a test say "the tuple guarding
	`State.SELECTED`" instead of "the third tuple", which would break the moment
	upstream reordered anything.
	"""
	tree = _parse(path)
	for node in tree.body:
		if not (isinstance(node, ast.FunctionDef) and node.name == name):
			continue
		records: list[dict[str, Any]] = []
		for stmt in ast.walk(node):
			if not isinstance(stmt, ast.If):
				continue
			tuples: list[dict[str, Any]] = []
			for cmp_node in ast.walk(stmt.test):
				if not isinstance(cmp_node, ast.Compare):
					continue
				# Only `role in/not in (...)`, not `State.X in states`.
				if not (isinstance(cmp_node.left, ast.Name) and cmp_node.left.id == "role"):
					continue
				for op, comparator in zip(cmp_node.ops, cmp_node.comparators):
					if not isinstance(op, (ast.In, ast.NotIn)):
						continue
					if not isinstance(comparator, (ast.Tuple, ast.List, ast.Set)):
						continue
					tuples.append(
						{
							"negated": isinstance(op, ast.NotIn),
							"roles": sorted(_member_name(e) for e in comparator.elts),
						}
					)
			if not tuples:
				continue
			body_states = sorted(
				{
					sub.attr
					for body_stmt in stmt.body
					for sub in ast.walk(body_stmt)
					if isinstance(sub, ast.Attribute)
					and isinstance(sub.value, ast.Name)
					and sub.value.id == "State"
				}
			)
			records.append({"line": stmt.lineno, "tuples": tuples, "bodyStates": body_states})
		if not records:
			raise ExtractionError(f"no `role in (...)` conditions found in {name} — has it been rewritten?")
		return records
	raise ExtractionError(f"no function `{name}` in {path}")


def _function_source(path: Path, name: str) -> str:
	"""Verbatim source of a function, so drift is detectable even without parsing it.

	`processAndLabelStates.py` encodes its rules as control flow, not as data.
	Turning that into a table would be a re-derivation, and a re-derivation is
	exactly what this script must not do — so the snapshot stores the text and
	the test pins it. When upstream edits the function the test fails and a human
	re-reads it, which is the correct outcome.
	"""
	tree = _parse(path)
	for node in tree.body:
		if isinstance(node, ast.FunctionDef) and node.name == name:
			lines = path.read_text(encoding="utf-8").splitlines()
			return "\n".join(lines[node.lineno - 1 : node.end_lineno])
	raise ExtractionError(f"no function `{name}` in {path}")


def extract(checkout: Path) -> dict[str, Any]:
	source = checkout / "source"
	if not source.is_dir():
		raise ExtractionError(f"{checkout} has no source/ directory — is this an NVDA checkout?")

	role_path = source / "controlTypes" / "role.py"
	state_path = source / "controlTypes" / "state.py"
	aria_path = source / "aria.py"
	filters_path = source / "controlTypes" / "processAndLabelStates.py"
	special_path = source / "controlTypes" / "roleAndStateSpecialCases.py"
	config_path = source / "config" / "configSpec.py"

	role_tree, state_tree, aria_tree = _parse(role_path), _parse(state_path), _parse(aria_path)
	role_assigns = _assignments(role_tree)
	state_assigns = _assignments(state_tree)
	aria_assigns = _assignments(aria_tree)

	role_where = "controlTypes/role.py"
	state_where = "controlTypes/state.py"
	aria_where = "aria.py"

	return {
		"_comment": (
			"Generated by scripts/extract-nvda-source.py from an NVDA checkout. "
			"Do not hand-edit: regenerate it. Every value here is read out of NVDA's "
			"own source, so a disagreement with src/data/nvda.ts is a defect in the "
			"TypeScript, never in this file."
		),
		"commit": _git_sha(checkout),
		"roleEnum": _enum_members(role_tree, "Role", role_where),
		"roleLabels": _labels(_need(role_assigns, "_roleLabels", role_where), role_where, "_roleLabels"),
		"silentRolesOnFocus": _member_set(
			_need(role_assigns, "silentRolesOnFocus", role_where), role_where, "silentRolesOnFocus"
		),
		"silentValuesForRoles": _member_set(
			_need(role_assigns, "silentValuesForRoles", role_where), role_where, "silentValuesForRoles"
		),
		"clickableRoles": _member_set(
			_need(role_assigns, "clickableRoles", role_where), role_where, "clickableRoles"
		),
		"stateEnum": _enum_members(state_tree, "State", state_where),
		"stateLabels": _labels(_need(state_assigns, "_stateLabels", state_where), state_where, "_stateLabels"),
		"negativeStateLabels": _labels(
			_need(state_assigns, "_negativeStateLabels", state_where), state_where, "_negativeStateLabels"
		),
		"landmarkRoles": _str_dict(
			_need(aria_assigns, "landmarkRoles", aria_where), aria_where, "landmarkRoles", value_is_member=False
		),
		"ariaHaspopupValuesToNVDAStates": _str_dict(
			_need(aria_assigns, "ariaHaspopupValuesToNVDAStates", aria_where),
			aria_where,
			"ariaHaspopupValuesToNVDAStates",
			value_is_member=True,
		),
		"ariaSortValuesToNVDAStates": _str_dict(
			_need(aria_assigns, "ariaSortValuesToNVDAStates", aria_where),
			aria_where,
			"ariaSortValuesToNVDAStates",
			value_is_member=True,
		),
		# Kept even though the chromium-ia2 substrate does not use it: the test
		# asserts it is NOT the path, and a reader who assumes it is (as the
		# reference document did) needs the table in front of them to see why.
		"ariaRolesToNVDARoles": _str_dict(
			_need(aria_assigns, "ariaRolesToNVDARoles", aria_where),
			aria_where,
			"ariaRolesToNVDARoles",
			value_is_member=True,
		),
		"lineSpans": {
			"_roleLabels": _line_span(role_tree, "_roleLabels", role_where),
			"silentRolesOnFocus": _line_span(role_tree, "silentRolesOnFocus", role_where),
			"silentValuesForRoles": _line_span(role_tree, "silentValuesForRoles", role_where),
			"clickableRoles": _line_span(role_tree, "clickableRoles", role_where),
			"_stateLabels": _line_span(state_tree, "_stateLabels", state_where),
			"_negativeStateLabels": _line_span(state_tree, "_negativeStateLabels", state_where),
			"landmarkRoles": _line_span(aria_tree, "landmarkRoles", aria_where),
			"ariaHaspopupValuesToNVDAStates": _line_span(
				aria_tree, "ariaHaspopupValuesToNVDAStates", aria_where
			),
			"ariaRolesToNVDARoles": _line_span(aria_tree, "ariaRolesToNVDARoles", aria_where),
		},
		"configDefaults": _config_defaults(config_path),
		"stateFilterSource": {
			"_processPositiveStates": _function_source(filters_path, "_processPositiveStates"),
			"_processNegativeStates": _function_source(filters_path, "_processNegativeStates"),
			"transformRoleStates": _function_source(special_path, "transformRoleStates"),
		},
		# The same rules reduced to data, so a test can compare *sets* rather
		# than search for substrings. Both forms are kept: the text catches a
		# rewrite this reducer would not understand, the records catch a member
		# added to or removed from a tuple, which the text cannot.
		"stateFilterRoleConditions": {
			"_processPositiveStates": _role_conditions(filters_path, "_processPositiveStates"),
			"_processNegativeStates": _role_conditions(filters_path, "_processNegativeStates"),
		},
	}


def _git_sha(checkout: Path) -> str:
	try:
		return subprocess.run(
			["git", "-C", str(checkout), "rev-parse", "HEAD"],
			capture_output=True,
			text=True,
			check=True,
		).stdout.strip()
	except (subprocess.CalledProcessError, FileNotFoundError) as exc:
		# Not defaulted to "unknown": the SHA is the entire warrant for calling
		# these citations re-read, and a snapshot that cannot name its commit is
		# worth less than no snapshot.
		raise ExtractionError(f"cannot read the checkout's commit SHA: {exc}") from exc


def main(argv: list[str]) -> int:
	if len(argv) != 2:
		print(f"usage: {argv[0]} <path-to-nvda-checkout>", file=sys.stderr)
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
