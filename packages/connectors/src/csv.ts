/**
 * Streaming-friendly delimited text parser (RFC 4180 quoting, any delimiter, CRLF/LF, UTF-8 BOM).
 * Returns each record with the line number it starts on, so every import issue can point at its source line.
 */

export interface CsvRecord { line: number; cells: string[] }

export function parseDelimited(text: string, delimiter = ","): CsvRecord[] {
  const out: CsvRecord[] = [];
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let line = 1;
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let startLine = 1;
  let any = false;

  const endCell = () => { cells.push(cell); cell = ""; };
  const endRecord = () => {
    endCell();
    if (!(cells.length === 1 && cells[0] === "" && !any)) out.push({ line: startLine, cells });
    cells = []; any = false;
  };

  for (; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (!any && cells.length === 0 && cell === "") startLine = line;
    if (ch === '"' && cell === "") { quoted = true; any = true; }
    else if (ch === delimiter) { endCell(); any = true; }
    else if (ch === "\r") { /* handled with \n */ }
    else if (ch === "\n") { endRecord(); line++; }
    else { cell += ch; any = true; }
  }
  if (cell !== "" || cells.length || any) endRecord();
  return out;
}

/** Turns records into objects keyed by the header row (first record). Extra cells are ignored, missing cells are "". */
export function withHeader(records: readonly CsvRecord[]): { header: string[]; rows: { line: number; get(col: string): string; cells: string[] }[] } {
  const [head, ...rest] = records;
  const header = (head?.cells ?? []).map(h => h.trim());
  const index = new Map(header.map((h, i) => [h, i]));
  return {
    header,
    rows: rest.map(r => ({ line: r.line, cells: r.cells, get: (col: string) => { const k = index.get(col); return k === undefined ? "" : (r.cells[k] ?? "").trim(); } }))
  };
}
