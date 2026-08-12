#!/usr/bin/env python3
"""Extract all assertions (both v2 assertions.csv format and legacy v1 tests.csv
format) from the fetched aria-at data into one master CSV."""
import csv
import json
import re
import os

BASE = os.path.dirname(os.path.abspath(__file__))

LEGACY = set("""banner breadcrumb checkbox-tri-state combobox-autocomplete-both-updated
combobox-select-only complementary contentinfo form main menubar-editor meter
rating-slider slider-multithumb""".split())

with open(os.path.join(BASE, "pattern_names.txt")) as f:
    ALL_PATTERNS = [l.strip() for l in f if l.strip()]

assert len(ALL_PATTERNS) == 40
NEWFMT = [p for p in ALL_PATTERNS if p not in LEGACY]
assert len(NEWFMT) == 27
assert len(LEGACY) == 13


def js_replace_first(s, old, new):
    idx = s.find(old)
    if idx == -1:
        return s
    return s[:idx] + new + s[idx + len(old):]


def slugify(statement, existing_ids):
    # crude camelCase slug for a human-readable synthetic id, mirroring the
    # spirit of aria-at's own assertionId (not byte-identical to their algorithm)
    words = re.findall(r"[A-Za-z0-9']+", statement)
    stop = {"is", "conveyed", "the", "a", "an", "of", "to", "as", "in", "that", "are"}
    sig = [w.strip("'") for w in words if w.lower() not in stop]
    sig = sig[:4] if sig else ["assertion"]
    slug = sig[0].lower() + "".join(w.capitalize() for w in sig[1:])
    slug = re.sub(r"[^A-Za-z0-9]", "", slug) or "assertion"
    base = slug
    i = 2
    while slug in existing_ids:
        slug = f"{base}{i}"
        i += 1
    return slug


records = []  # dicts: pattern, assertionId, priority, statement, source

# ---------- new-format (v2) patterns ----------
for p in NEWFMT:
    path = os.path.join(BASE, "assertions", f"{p}.csv")
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        for row in reader:
            records.append({
                "pattern": p,
                "assertionId": row["assertionId"].strip(),
                "priority": row["priority"].strip(),
                "statement": row["assertionStatement"].strip(),
                "phrase": row.get("assertionPhrase", "").strip(),
                "refIds": row.get("refIds", "").strip(),
                "source": "v2_assertions_csv",
            })

# ---------- legacy (v1) patterns: derive assertions.csv equivalent from tests.csv ----------
for p in LEGACY:
    path = os.path.join(BASE, "legacy_tests", f"{p}.csv")
    with open(path, newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        raw_assertions = []
        for row in reader:
            for col in row:
                if col.startswith("assertion"):
                    val = row[col]
                    if val and val.strip() != "":
                        raw_assertions.append(val)

    # Mirror scripts/v2maker.js makeAssertionsCsvData exactly:
    p1 = [a for a in raw_assertions if "2:" not in a]
    p2 = [a for a in raw_assertions if "2:" in a]
    p1 = [js_replace_first(a, "1:", "") for a in p1]
    p2 = [js_replace_first(a, "2:", "") for a in p2]
    norm = lambda a: re.sub(r"\s+", " ", a).strip()
    p1 = list(dict.fromkeys(norm(a) for a in p1))  # dedupe, preserve order (Set-like)
    p2 = list(dict.fromkeys(norm(a) for a in p2))
    # Remove p1 assertions duplicated in p2 (keep p2 priority only) -- mirrors source script
    p2set = set(p2)
    p1 = [a for a in p1 if a not in p2set]

    existing_ids = set()
    for a in p1:
        aid = slugify(a, existing_ids)
        existing_ids.add(aid)
        records.append({
            "pattern": p, "assertionId": aid, "priority": "1",
            "statement": a, "phrase": "", "refIds": "", "source": "v1_tests_csv_derived",
        })
    for a in p2:
        aid = slugify(a, existing_ids)
        existing_ids.add(aid)
        records.append({
            "pattern": p, "assertionId": aid, "priority": "2",
            "statement": a, "phrase": "", "refIds": "", "source": "v1_tests_csv_derived",
        })

# ---------- write master csv ----------
out_path = os.path.join(BASE, "master_assertions.csv")
with open(out_path, "w", newline="", encoding="utf-8") as f:
    writer = csv.DictWriter(f, fieldnames=["pattern", "assertionId", "priority", "statement", "phrase", "refIds", "source"])
    writer.writeheader()
    for r in records:
        writer.writerow(r)

print(f"Total records: {len(records)}")
from collections import Counter
prio_counter = Counter(r["priority"] for r in records)
print("Priority distribution:", dict(prio_counter))
src_counter = Counter(r["source"] for r in records)
print("Source distribution:", dict(src_counter))

# Per pattern P1 counts
per_pattern_p1 = Counter(r["pattern"] for r in records if r["priority"] == "1")
print(f"\nPatterns with 0 P1 assertions (suspicious): {[p for p in ALL_PATTERNS if per_pattern_p1.get(p,0)==0]}")
print(f"Total distinct patterns represented: {len(set(r['pattern'] for r in records))}")
