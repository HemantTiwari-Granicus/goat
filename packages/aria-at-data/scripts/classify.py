#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import csv
import json
import os

BASE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------------------
# Explicit per-(pattern, assertionId) overrides for cases individually
# investigated against tests.csv context (see research notes in chat).
# ---------------------------------------------------------------------------
OVERRIDES = {
    # AT-internal navigation-mode switch (browse/virtual-cursor -> focus/PC-cursor).
    # Not derivable from the page's AX tree at all -- it's the AT's own state machine.
    ("menubar-editor", "changeModeFromReading"): (
        "UNSAT", None,
        "Tests whether the AT itself switched internal navigation mode (browse/virtual "
        "cursor -> focus/PC cursor) and announced that switch. This is AT product-internal "
        "state (each AT has its own auto-switch heuristics: NVDA focus mode, JAWS PC cursor, "
        "VO quick nav), not a property of the page's accessibility tree.",
    ),
    # Suppression of an announcement, but tied specifically to "reading mode" (virtual
    # cursor) vs interaction mode -- an AT-mode-dependent behavioral nuance, not a page fact.
    ("combobox-select-only", "textFocusedOptionPopup"): (
        "UNSAT", None,
        "Asserts that text is NOT announced specifically in reading-mode/virtual-cursor "
        "context when a combobox is opened (the interaction-mode variant of the same test "
        "instead asserts a *state* is not conveyed). This is testing an AT-specific, "
        "navigation-mode-dependent suppression convention, not a page/AX-tree property.",
    ),
    # Live region auto-announcement (alert pop-up). New node + implicit aria-live=assertive.
    ("alert", "roleAlert"): (
        "VSR", "live-region announcement",
        "Role of a newly-inserted, unnavigated-to node must be spontaneously announced "
        "(role=alert implies an implicit live region). Requires simulating AT announcement "
        "behavior for live-region insertions, not just reading a focused node's properties.",
    ),
    ("alert", "textHello"): (
        "VSR", "live-region announcement",
        "Text of a newly-inserted, unnavigated-to live region must be spontaneously "
        "announced without the user moving focus/cursor there -- requires simulating "
        "live-region announcement output, not just node inspection.",
    ),
    # Negative live-region case: confirms silence despite a DOM mutation.
    ("meter", "updatedValueNotScreen"): (
        "VSR", "live-region announcement",
        "Explicitly an assertion about screen reader OUTPUT ('the screen reader stays "
        "silent') on an unprompted DOM value change. Requires the same live-region "
        "announcement-modeling capability as the alert pattern, just asserting the negative.",
    ),
    # Reading-cursor containment at a modal boundary -- sequential tree-walk/boundary
    # behavior, not a single node's static property.
    ("modal-dialog", "cursorAtAddDeliveryAddressHeading"): (
        "VSR", "focus/reading-cursor containment",
        "Tests where the AT's reading/virtual cursor lands after repeated attempts to "
        "navigate past a modal's edge -- a sequential-traversal/boundary behavior, not a "
        "single node's static property.",
    ),
    ("modal-dialog", "cursorAtCancelButton"): (
        "VSR", "focus/reading-cursor containment",
        "Tests where the AT's reading/virtual cursor lands after repeated attempts to "
        "navigate past a modal's edge -- a sequential-traversal/boundary behavior, not a "
        "single node's static property.",
    ),
    ("modal-dialog", "cursorAtAddressAddedHeading"): (
        "VSR", "focus/reading-cursor containment",
        "Same as above, for the nested modal's top edge.",
    ),
    ("modal-dialog", "cursorAtOKButton"): (
        "VSR", "focus/reading-cursor containment",
        "Same as above, for the nested modal's bottom edge.",
    ),
}

# ---------------------------------------------------------------------------
# Generic keyword/substring rules, evaluated in order (first match wins).
# Each entry: (test_fn, bucket, kind_or_None, reason)
# ---------------------------------------------------------------------------


def has(sub):
    return lambda s: sub.lower() in s.lower()


def starts(sub):
    return lambda s: s.lower().startswith(sub.lower())


RULES = [
    # --- Boundaries: entering/leaving a structural container while navigating (VSR) ---
    (lambda s: "boundary is conveyed" in s.lower(), "VSR", "landmark/container boundary",
     "Boundary-crossing announcement (entering/leaving a landmark, list, or group) is a "
     "reading-order/navigation behavior, not a property of any single AX node."),

    # --- Explicit transitions (AX_DELTA) ---
    (has("change in state"), "AX_DELTA", None,
     "Explicitly asserts a state TRANSITION is conveyed; requires before/after AX-tree "
     "capture, but no real AT -- a deterministic boolean/enum property flip."),
    (has("change in mode") , "UNSAT", None,
     "AT-internal navigation-mode transition, not a page/AX-tree property."),

    # --- Roles ---
    (lambda s: "role" in s.lower() and "is conveyed" in s.lower(), "AX_STATIC", "role",
     "Accessible role of a single node at rest."),

    # --- Names ---
    (lambda s: s.lower().startswith("name") and "is conveyed" in s.lower(), "AX_STATIC", "accessible name",
     "Accessible name of a single node at rest (computed via the accname algorithm)."),
    (lambda s: "name of" in s.lower() and "is conveyed" in s.lower(), "AX_STATIC", "accessible name",
     "Accessible name of a single node at rest."),
    (lambda s: "the name " in s.lower() and "is conveyed" in s.lower(), "AX_STATIC", "accessible name",
     "Accessible name of a single node at rest."),
    (lambda s: s.lower().startswith("the menubar name") or s.lower().startswith("the menu item name"),
     "AX_STATIC", "accessible name", "Accessible name of a single node at rest."),
    (lambda s: s.lower().startswith("the name and role of"), "AX_STATIC", "role + accessible name",
     "Bundled role+name of a single group node at rest."),

    # --- States (at rest) vs value-suppression edge cases ---
    (has("is not conveyed") , "AX_STATIC", "value (valuetext-over-valuenow / redundancy suppression)",
     "Negative assertion about a raw numeric value or option text NOT being additionally "
     "announced; governed by the deterministic, spec-mandated rule that aria-valuetext "
     "(when present) is used INSTEAD of aria-valuenow -- computable by inspecting whether "
     "valuetext is present on the node, no real AT required. FLAG: relies on assuming AT "
     "follows the spec rule uniformly, which is exactly the kind of cross-AT inconsistency "
     "aria-at exists to catch."),
    (lambda s: s.lower().startswith("state") and "change" not in s.lower(), "AX_STATIC", "boolean/enum state",
     "Boolean/enum state (checked/expanded/selected/collapsed/etc.) of a single node at rest."),
    (lambda s: "state of" in s.lower(), "AX_STATIC", "boolean/enum state",
     "Boolean/enum state of a single node at rest."),
    (lambda s: s.lower() in ("the checked state is conveyed", "the unchecked state is conveyed",
                              "the disabled state is conveyed"),
     "AX_STATIC", "boolean/enum state", "Boolean state of a single node at rest."),
    (has("state, '"), "AX_STATIC", "boolean/enum state", "Boolean/enum state of a single node at rest."),

    # --- Values ---
    (lambda s: s.lower().startswith("value") and "is conveyed" in s.lower(), "AX_STATIC", "value (valuenow/valuetext)",
     "Numeric or text value of a range-type widget at rest."),
    (has("numeric value") , "AX_STATIC", "value (valuenow/valuetext)", "Numeric value at rest."),
    (has("textual value"), "AX_STATIC", "value (valuenow/valuetext)", "Text-alternative value (valuetext) at rest."),
    (has("text value"), "AX_STATIC", "value (valuenow/valuetext)", "Text value (valuetext) at rest."),
    (has("minimum value"), "AX_STATIC", "value (valuemin)", "Range minimum property at rest."),
    (has("maximum value"), "AX_STATIC", "value (valuemax)", "Range maximum property at rest."),

    # --- Set position / set size ---
    (has("position of the focused option"), "AX_STATIC", "set position (posinset-equivalent)",
     "Position of the currently-focused option within its popup, queried via an explicit "
     "'read current focus' command -- a static index/posinset-equivalent property of that "
     "node, not observed across a reading traversal. FLAG: adjacent to the VSR concept of "
     "'position conveyed while reading'; classified AX_STATIC here because test context "
     "shows a single-node query, not a traversal."),
    (has("number of options in the popup"), "AX_STATIC", "set size (setsize-equivalent)",
     "Total option count in a popup, queried via an explicit 'read current focus' command -- "
     "a static setsize-equivalent property of the popup subtree."),
    (has("number of list items"), "AX_STATIC", "set size (setsize-equivalent)",
     "Static count of list children."),
    (has("number of items in the list"), "AX_STATIC", "set size (setsize-equivalent)",
     "Static count of list children."),

    # --- Headings / levels ---
    (has("heading level"), "AX_STATIC", "property (level)", "aria-level / heading level of a node at rest."),

    # --- Content of cells/headers/options ---
    (has("content of the cell"), "AX_STATIC", "accessible name/content", "Text content of a focused grid cell at rest."),
    (has("content of the column header"), "AX_STATIC", "accessible name/content", "Text content of a column header at rest."),
    (has("text of the selected option"), "AX_STATIC", "accessible name/content", "Text of a selected option at rest."),
    (has("text of the focused option"), "AX_STATIC", "accessible name/content", "Text of the focused option at rest (positive case)."),
    (has("text of the automatically completed option"), "AX_STATIC", "value/content", "Autocompleted substring in an input's value at rest."),

    # --- Editable / textbox properties ---
    (has("ability to enter"), "AX_STATIC", "property (editable/textbox)", "Editability of a node (role=textbox/contenteditable) at rest."),

    # --- Descriptions / relations ---
    (has("description is conveyed"), "AX_STATIC", "relation (describedby)", "Accessible description (aria-describedby) of a node at rest."),
    (has("error message"), "AX_STATIC", "relation (errormessage/describedby)", "Accessible error text relation of an invalid node at rest."),

    # --- Autocomplete / haspopup / orientation / access key ---
    (has("presence of autocomplete behavior"), "AX_STATIC", "property (autocomplete)", "aria-autocomplete value of a node at rest."),
    (has("availability of a submenu"), "AX_STATIC", "property (haspopup)", "aria-haspopup of the focused menu item at rest."),
    (has("orientation"), "AX_STATIC", "property (orientation)", "aria-orientation of a node at rest."),
    (has("access key"), "AX_STATIC", "property (keyshortcuts)",
     "HTML accesskey maps to the AX 'keyshortcuts' property per HTML-AAM -- statically "
     "present on the node. FLAG: whether/how an AT actually voices access keys is somewhat "
     "verbosity/convention-dependent in practice."),

    # --- Cursor / caret / text selection (DOM-level, not AT reading cursor) ---
    (has("cursor position"), "AX_STATIC", "property (text caret/selection offset)",
     "Text-editing caret offset within an input, a plain DOM selectionStart/-End fact "
     "queryable without any AT."),
    (has("state of the text in the input"), "AX_STATIC", "property (text selection range)",
     "Whether autocompleted text is selected -- a DOM selectionStart!=selectionEnd fact."),

    # --- AT-internal navigation-mode switch (broad form; P2 in most patterns, P1 in
    #     menubar-editor which is handled via OVERRIDES) ---
    (lambda s: "switched from" in s.lower() and "mode" in s.lower(), "UNSAT", None,
     "AT-internal navigation-mode transition (browse/reading mode -> interaction/focus "
     "mode). Same reasoning as the menubar-editor P1 override: this is the AT's own state "
     "machine, not a page/AX-tree property, and differs by AT product."),

    # --- Broad set-position / set-size catch-alls (menu items, radio buttons, tabs,
    #     grid rows/columns -- same posinset/setsize-equivalent reasoning as the popup
    #     option case above, just other widget families) ---
    (has("position of the"), "AX_STATIC", "set position (posinset-equivalent)",
     "Position of a focused item within its containing set (menu/radiogroup/tablist/grid), "
     "queried via an explicit 'read current focus' command -- a static index/posinset-"
     "equivalent property."),
    (has("number of"), "AX_STATIC", "set size (setsize-equivalent)",
     "Total item/row/column count of a containing set -- a static setsize-equivalent "
     "property of that subtree."),
    (has("column number of the cell"), "AX_STATIC", "property (grid column index)",
     "aria-colindex-equivalent property of the focused cell at rest."),
    (has("row number of the cell"), "AX_STATIC", "property (grid row index)",
     "aria-rowindex-equivalent property of the focused cell at rest."),

    # --- Misc single-node content/property catch-alls ---
    (has("support for edit commands"), "AX_STATIC", "property (editable/textbox)",
     "Editability of the input at rest (same bucket as 'ability to enter/edit text'). "
     "FLAG: softer call -- 'support for edit commands' could also be read as AT help-text "
     "verbosity, which would be more UNSAT-flavored."),
    (lambda s: "text" in s.lower() and "is conveyed" in s.lower(), "AX_STATIC", "accessible name/content",
     "Static text content of a node at rest (broad catch-all for remaining 'text ... is "
     "conveyed' phrasings)."),
]


def classify(pattern, assertion_id, statement):
    key = (pattern, assertion_id)
    if key in OVERRIDES:
        bucket, kind, reason = OVERRIDES[key]
        return bucket, kind, reason, "override"
    for test_fn, bucket, kind, reason in RULES:
        if test_fn(statement):
            return bucket, kind, reason, "rule"
    return None, None, None, "UNMATCHED"


def main():
    with open(os.path.join(BASE, "master_assertions.csv"), newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    out_rows = []
    unmatched = []
    for r in rows:
        bucket, kind, reason, how = classify(r["pattern"], r["assertionId"], r["statement"])
        if bucket is None:
            unmatched.append(r)
            bucket, kind, reason = "UNCLASSIFIED", None, None
        out_rows.append({**r, "bucket": bucket, "kind": kind or "", "reason": reason or "", "match": how})

    with open(os.path.join(BASE, "classified_assertions.csv"), "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["pattern", "assertionId", "priority", "statement", "phrase", "refIds", "source", "bucket", "kind", "reason", "match"])
        writer.writeheader()
        for r in out_rows:
            writer.writerow(r)

    print(f"Total rows: {len(out_rows)}; unmatched: {len(unmatched)}")
    for r in unmatched:
        print("UNMATCHED:", r["pattern"], r["assertionId"], "P"+r["priority"], "|", r["statement"])


if __name__ == "__main__":
    main()
