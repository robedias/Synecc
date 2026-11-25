"""Build SyNECC documentation artefacts from docs/catalog/synecc-catalog.json.

Outputs:
  docs/panel/catalog.json   data for the HTML build panel (fetch)
  docs/panel/catalog.js     same data as a script, so the panel also opens from disk
  docs/catalog/CATALOG.md   module catalogue in Markdown
  docs/help/HELP_INDEX.md   indexed help (A-Z) generated from submodule help and the glossary
  docs/user-guide/*.md      one user guide page per module (generated block + hand-written how-to kept)

Run from the repository root:  python docs/catalog/build_catalog.py
The script fails if the catalogue is inconsistent (unknown module, app, book or stage).
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "catalog" / "synecc-catalog.json"


def load():
    with open(SRC, encoding="utf-8") as fh:
        return json.load(fh)


def validate(c):
    errors = []
    stages = c["meta"]["stages"]
    mods = {m["id"] for m in c["modules"]}
    apps = {a["id"] for a in c["apps"]}
    books = {b["id"] for b in c["books"]}
    refs = {r["id"] for r in c["references"]}
    families = {s[0] for s in c["screens"]}
    phases = {p["id"] for p in c["phases"]}
    seen_screens = set()
    for m in c["modules"]:
        if m["phase"] not in phases:
            errors.append(f"{m['id']}: unknown phase {m['phase']}")
        for d in m.get("depends_on", []):
            if d not in mods:
                errors.append(f"{m['id']}: depends on unknown module {d}")
        for i in m.get("integrations", []):
            if i["target"] not in mods and i["target"] not in apps:
                errors.append(f"{m['id']}: integration target {i['target']} unknown")
        for b in m.get("books", []):
            if b not in books:
                errors.append(f"{m['id']}: unknown book {b}")
        for r in m.get("references", []):
            if r not in refs:
                errors.append(f"{m['id']}: unknown reference {r}")
        for s in m["submodules"]:
            if s["stage"] not in stages:
                errors.append(f"{s['id']}: unknown stage {s['stage']}")
            for f in s["screens"]:
                if f not in families:
                    errors.append(f"{s['id']}: screen {f} not in the screen list")
                seen_screens.add(f)
    for s in c["screens"]:
        if s[2] not in mods:
            errors.append(f"screen {s[0]}: unknown module {s[2]}")
    for t in c.get("tables", []):
        if t["module"] not in mods:
            errors.append(f"table {t['table']}: unknown module {t['module']}")
    return errors


def progress(c):
    n = len(c["meta"]["stages"]) - 1
    idx = {s: i for i, s in enumerate(c["meta"]["stages"])}
    out = {}
    for m in c["modules"]:
        subs = m["submodules"]
        out[m["id"]] = round(100 * sum(idx[s["stage"]] for s in subs) / (n * len(subs))) if subs else 0
    return out


def md_catalogue(c):
    prog = progress(c)
    names = {m["id"]: m["name"] for m in c["modules"]}
    names.update({a["id"]: a["name"] for a in c["apps"]})
    books = {b["id"]: b for b in c["books"]}
    lines = [f"# {c['meta']['product']} module catalogue", "",
             f"Generated from `synecc-catalog.json` (version {c['meta']['version']}, updated {c['meta']['updated']}). Do not edit by hand.", "",
             f"> {c['meta']['rule']}", "", "## Modules at a glance", "",
             "| ID | Module | Group | Phase | Priority | Progress |", "| --- | --- | --- | --- | --- | --- |"]
    for m in c["modules"]:
        lines.append(f"| {m['id']} | {m['name']} | {m['group']} | {m['phase']} | {m['priority']} | {prog[m['id']]}% |")
    for m in c["modules"]:
        lines += ["", f"## {m['id']} {m['name']}", "", m["purpose"], "",
                  f"- **Group / phase / priority:** {m['group']} / {m['phase']} / {m['priority']}",
                  f"- **Depends on:** {', '.join(f'{d} {names[d]}' for d in m.get('depends_on', [])) or 'none'}",
                  f"- **Personas:** {', '.join(m['personas'])}",
                  f"- **Concepts:** {', '.join(m['concepts'])}",
                  f"- **Network knowledge and standards:** {', '.join(m['knowledge'])}",
                  f"- **Books:** {'; '.join(books[b]['title'] for b in m['books'])}",
                  f"- **Prerequisites:** {'; '.join(m['prerequisites'])}", "", "**Correlations**", ""]
        for i in m.get("integrations", []):
            lines.append(f"- {names[i['target']]}: {i['how']}")
        lines += ["", "| Submodule | Stage | Functions | Objects | Stitch screens |", "| --- | --- | --- | --- | --- |"]
        for s in m["submodules"]:
            lines.append(f"| {s['id']} {s['name']} | {s['stage']} | {'; '.join(s['functions'])} | {', '.join(s['objects'])} | {', '.join(s['screens'])} |")
    return "\n".join(lines) + "\n"


def md_help(c):
    entries = []
    for m in c["modules"]:
        for s in m["submodules"]:
            entries.append((s["name"], f"{s['id']} {m['name']}", s["help"]))
    for g in c["glossary"]:
        entries.append((g["term"], "Glossary", g["def"]))
    entries.sort(key=lambda e: e[0].lower())
    lines = ["# SyNECC help index", "", "Generated from `docs/catalog/synecc-catalog.json`. Do not edit by hand.", ""]
    letter = None
    for key, where, text in entries:
        if key[0].upper() != letter:
            letter = key[0].upper()
            lines += ["", f"## {letter}", ""]
        lines.append(f"- **{key}** ({where}): {text}")
    return "\n".join(lines) + "\n"


GEN_START = "<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->"
GEN_END = "<!-- GENERATED:END -->"


def slug(text):
    return "".join(ch.lower() if ch.isalnum() else "-" for ch in text).strip("-").replace("--", "-")


def guide_pages(c):
    """Write docs/user-guide/<id>-<name>.md. The generated block is refreshed; text outside it is kept."""
    names = {m["id"]: m["name"] for m in c["modules"]}
    names.update({a["id"]: a["name"] for a in c["apps"]})
    out_dir = ROOT / "docs" / "user-guide"
    out_dir.mkdir(parents=True, exist_ok=True)
    index = ["# SyNECC user guide", "", "One page per module. The generated part of each page comes from the catalogue;",
             "write how-to steps and screenshots below the generated block as the module is built.", ""]
    for m in c["modules"]:
        fname = f"{m['id']}-{slug(m['name'])}.md"
        gen = [GEN_START, f"# {m['id']} {m['name']}", "", m["purpose"], "",
               f"*Phase {m['phase']} · Priority {m['priority']}*", "", "## What you can do", ""]
        for s in m["submodules"]:
            gen.append(f"- **{s['name']}** ({s['stage']}): {s['help']}")
        gen += ["", "## Where the data comes from", ""]
        for i in m.get("integrations", []):
            gen.append(f"- **{names[i['target']]}**: {i['how']}")
        gen += ["", "## Before you start", ""] + [f"- {p}" for p in m["prerequisites"]]
        gen += ["", "## Terms", "", ", ".join(m["concepts"]) + ".", GEN_END]
        path = out_dir / fname
        manual = "\n\n## How-to\n\n_To be written when the module is built._\n"
        if path.exists():
            old = path.read_text(encoding="utf-8")
            if GEN_END in old:
                manual = old.split(GEN_END, 1)[1]
        path.write_text("\n".join(gen) + manual, encoding="utf-8")
        index.append(f"- [{m['id']} {m['name']}]({fname})")
    (out_dir / "README.md").write_text("\n".join(index) + "\n", encoding="utf-8")


def main():
    c = load()
    errors = validate(c)
    if errors:
        print("Catalogue errors:\n  " + "\n  ".join(errors))
        sys.exit(1)
    panel = ROOT / "docs" / "panel"
    panel.mkdir(parents=True, exist_ok=True)
    data = json.dumps(c, ensure_ascii=False, separators=(",", ":"))
    (panel / "catalog.json").write_text(data, encoding="utf-8")
    (panel / "catalog.js").write_text("window.SYNECC_CATALOG = " + data + ";\n", encoding="utf-8")
    (ROOT / "docs" / "catalog" / "CATALOG.md").write_text(md_catalogue(c), encoding="utf-8")
    help_dir = ROOT / "docs" / "help"
    help_dir.mkdir(parents=True, exist_ok=True)
    (help_dir / "HELP_INDEX.md").write_text(md_help(c), encoding="utf-8")
    guide_pages(c)
    subs = sum(len(m["submodules"]) for m in c["modules"])
    print(f"OK: {len(c['modules'])} modules, {subs} submodules, {len(c['screens'])} screen families.")


if __name__ == "__main__":
    main()
