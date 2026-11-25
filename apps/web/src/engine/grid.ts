/**
 * Data grid query engine: quick search, column filters, advanced filters, sorting and paging.
 * Pure functions so the state can be frozen in tests (Input state X -> Output state Y).
 */
import { parsePrefix } from "@synecc/ddi-model";
import type { FieldDef, Row } from "./types";

export const PAGE_SIZES = [10, 25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export interface AdvancedFilter {
  key: string;
  /** contains (text), eq (select), between (range or date; either bound may be empty). */
  op: "contains" | "eq" | "between";
  value?: string;
  from?: string;
  to?: string;
}

export interface GridQuery {
  search: string;
  columnFilters: Readonly<Record<string, string>>;
  advanced: readonly AdvancedFilter[];
  sort?: { key: string; dir: "asc" | "desc" };
  page: number;
  pageSize: PageSize;
}

export const emptyQuery = (pageSize: PageSize = 25): GridQuery => ({ search: "", columnFilters: {}, advanced: [], page: 1, pageSize });

const text = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const norm = (v: unknown): string => text(v).toLowerCase();

function matchesAdvanced(row: Row, f: AdvancedFilter, field: FieldDef | undefined): boolean {
  const v = row[f.key];
  if (f.op === "contains") return !f.value || norm(v).includes(f.value.toLowerCase());
  if (f.op === "eq") return !f.value || text(v) === f.value;
  // between: numbers compare numerically, dates (ISO yyyy-mm-dd) compare as strings.
  if (field?.type === "number") {
    const n = Number(v);
    if (f.from !== undefined && f.from !== "" && !(n >= Number(f.from))) return false;
    if (f.to !== undefined && f.to !== "" && !(n <= Number(f.to))) return false;
    return true;
  }
  const s = text(v);
  if (f.from && (s === "" || s < f.from)) return false;
  if (f.to && (s === "" || s > f.to)) return false;
  return true;
}

export function filterRows(rows: readonly Row[], fields: readonly FieldDef[], q: Pick<GridQuery, "search" | "columnFilters" | "advanced">): Row[] {
  const terms = q.search.toLowerCase().split(/\s+/).filter(Boolean);
  const byKey = new Map(fields.map(f => [f.key, f]));
  return rows.filter(row => {
    if (terms.length) {
      const hay = fields.map(f => norm(row[f.key])).join(" ");
      if (!terms.every(t => hay.includes(t))) return false;
    }
    for (const [key, value] of Object.entries(q.columnFilters)) {
      if (value && !norm(row[key]).includes(value.toLowerCase())) return false;
    }
    return q.advanced.every(f => matchesAdvanced(row, f, byKey.get(f.key)));
  });
}

function cidrKey(v: unknown): [number, bigint, number] | undefined {
  try { const p = parsePrefix(text(v), false); return [p.family, p.network, p.length]; } catch { return undefined; }
}

export function compareValues(a: unknown, b: unknown, field: FieldDef | undefined): number {
  const ea = a === undefined || a === "", eb = b === undefined || b === "";
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // empty values sort last
  if (field?.type === "number") return Number(a) - Number(b);
  if (field?.type === "cidr") {
    const ka = cidrKey(a), kb = cidrKey(b);
    if (ka && kb) {
      if (ka[0] !== kb[0]) return ka[0] - kb[0];
      if (ka[1] !== kb[1]) return ka[1] < kb[1] ? -1 : 1;
      return ka[2] - kb[2];
    }
  }
  return text(a).localeCompare(text(b), "en", { numeric: true, sensitivity: "base" });
}

export function sortRows(rows: readonly Row[], fields: readonly FieldDef[], sort: GridQuery["sort"]): Row[] {
  if (!sort) return [...rows];
  const field = fields.find(f => f.key === sort.key);
  const sign = sort.dir === "asc" ? 1 : -1;
  // Stable sort: ties keep their incoming order.
  return rows.map((r, i) => [r, i] as const)
    .sort(([a, ia], [b, ib]) => (compareValues(a[sort.key], b[sort.key], field) * sign) || ia - ib)
    .map(([r]) => r);
}

export interface GridResult {
  /** Filtered and sorted rows across all pages (used by Previous / Next in the drawer). */
  all: Row[];
  pageRows: Row[];
  total: number;
  pageCount: number;
  /** Page after clamping to the available range. */
  page: number;
}

export function applyQuery(rows: readonly Row[], fields: readonly FieldDef[], q: GridQuery): GridResult {
  const all = sortRows(filterRows(rows, fields, q), fields, q.sort);
  const pageCount = Math.max(1, Math.ceil(all.length / q.pageSize));
  const page = Math.min(Math.max(1, q.page), pageCount);
  const start = (page - 1) * q.pageSize;
  return { all, pageRows: all.slice(start, start + q.pageSize), total: all.length, pageCount, page };
}

/** Next sort state when a column header is clicked: none -> asc -> desc -> none. */
export function nextSort(current: GridQuery["sort"], key: string): GridQuery["sort"] {
  if (!current || current.key !== key) return { key, dir: "asc" };
  return current.dir === "asc" ? { key, dir: "desc" } : undefined;
}

/**
 * CSV export (RFC 4180 quoting). Cells that start with = + - @ or a tab are prefixed with an apostrophe
 * so spreadsheets do not run them as formulas (CSV injection).
 */
export function toCsv(rows: readonly Row[], fields: readonly FieldDef[]): string {
  const cell = (v: unknown): string => {
    let s = text(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [fields.map(f => cell(f.label)).join(","), ...rows.map(r => fields.map(f => cell(r[f.key])).join(","))];
  return lines.join("\r\n") + "\r\n";
}
