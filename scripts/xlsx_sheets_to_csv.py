"""
Split an Infoblox CSV-import workbook (one sheet per grid or company) into one CSV file per sheet.
Standard library only; read-only on the source. Run with `python -I` and write the output OUTSIDE the repository:
customer exports never enter git.

    python -I scripts/xlsx_sheets_to_csv.py <workbook.xlsx> <output folder>
"""
import csv
import os
import sys
import zipfile
from xml.etree import ElementTree as ET

M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def col_index(ref: str) -> int:
    n = 0
    for ch in ref:
        if ch.isalpha():
            n = n * 26 + (ord(ch.upper()) - 64)
        else:
            break
    return n - 1


def main(src: str, out_dir: str) -> None:
    os.makedirs(out_dir, exist_ok=True)
    z = zipfile.ZipFile(src)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        shared = ["".join(t.text or "" for t in si.iter(M + "t")) for si in ET.parse(z.open("xl/sharedStrings.xml")).getroot().findall(M + "si")]
    rels = {r.get("Id"): r.get("Target") for r in ET.parse(z.open("xl/_rels/workbook.xml.rels")).getroot()}
    for sheet in ET.parse(z.open("xl/workbook.xml")).getroot().find(M + "sheets"):
        target = rels[sheet.get(R)].lstrip("/")
        target = target if target.startswith("xl/") else "xl/" + target
        safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in sheet.get("name"))
        path = os.path.join(out_dir, f"{safe}.csv")
        rows = 0
        with open(path, "w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            for _, el in ET.iterparse(z.open(target)):
                if el.tag != M + "row":
                    continue
                cells = {}
                for c in el.findall(M + "c"):
                    v = c.find(M + "v")
                    t = c.get("t")
                    val = v.text if v is not None else ""
                    if t == "s" and val:
                        val = shared[int(val)]
                    elif t == "inlineStr":
                        val = "".join(x.text or "" for x in c.iter(M + "t"))
                    cells[col_index(c.get("r", "A"))] = val or ""
                width = max(cells) + 1 if cells else 0
                w.writerow([cells.get(i, "") for i in range(width)])
                rows += 1
                el.clear()
        print(f"{sheet.get('name')}: {rows} rows -> {path}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
