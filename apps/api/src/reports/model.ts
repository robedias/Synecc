/**
 * Report model (catalogue M13.1). A report is built once from the database and rendered to any format:
 * CSV (its primary table), Excel .xlsx (a summary sheet plus one sheet per table), Word .docx and HTML.
 */

export interface Column { key: string; label: string; type?: "text" | "number" | "percent" | "date" }
export type Cell = string | number | null | undefined;
export type Section =
  | { kind: "figures"; title: string; items: { label: string; value: Cell; tone?: "good" | "warn" | "crit" }[] }
  | { kind: "table"; title: string; columns: Column[]; rows: Record<string, Cell>[]; note?: string }
  | { kind: "text"; title: string; body: string };

export interface Report {
  id: string;
  title: string;
  subtitle: string;
  customer?: string;
  generatedAt: string;
  generatedBy?: string;
  sections: Section[];
  /** Index (among table sections) of the table a CSV export contains. */
  primaryTable?: number;
}

export type Format = "csv" | "xlsx" | "docx" | "html";

export const MIME: Record<Format, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html; charset=utf-8"
};

export const tables = (r: Report) => r.sections.filter((s): s is Extract<Section, { kind: "table" }> => s.kind === "table");

export function cellText(v: Cell, type?: Column["type"]): string {
  if (v === null || v === undefined) return "";
  if (type === "percent" && typeof v === "number") return `${v}%`;
  return String(v);
}

/** Safe file name: report id, company and date only. */
export function fileName(r: Report, f: Format): string {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `synecc-${slug(r.id)}${r.customer ? "-" + slug(r.customer) : ""}-${r.generatedAt.slice(0, 10)}.${f}`;
}
