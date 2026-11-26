/** Record form rules: required fields, type checks and unsaved-change detection. */
import { parsePrefix } from "@synecc/ddi-model";
import type { FieldDef, Row } from "./types";

export type Values = Record<string, string | number | undefined>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validate(fields: readonly FieldDef[], values: Values): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    if (f.readOnly) continue;
    const raw = values[f.key];
    const s = raw === undefined ? "" : String(raw).trim();
    if (!s) { if (f.required) errors[f.key] = `${f.label} is required.`; continue; }
    if (s.length > 500) errors[f.key] = `${f.label} is too long (500 characters maximum).`;
    else if (f.type === "email" && !EMAIL.test(s)) errors[f.key] = "Enter a valid email address.";
    else if (f.type === "number" && !Number.isFinite(Number(s))) errors[f.key] = "Enter a number.";
    else if (f.type === "date" && !ISO_DATE.test(s)) errors[f.key] = "Use the format YYYY-MM-DD.";
    else if (f.type === "select" && f.options && !f.options.includes(s)) errors[f.key] = "Pick a value from the list.";
    else if (f.type === "multiselect" && f.options && splitList(s).some(x => !f.options!.includes(x))) errors[f.key] = "Pick values from the list.";
    else if (f.type === "cidr") {
      try { parsePrefix(s); } catch (e) { errors[f.key] = e instanceof Error ? e.message : "Enter a valid prefix."; }
    }
  }
  return errors;
}

/** Converts form values to the stored shape (numbers become numbers, text is trimmed). */
export function normalize(fields: readonly FieldDef[], values: Values): Values {
  const out: Values = {};
  for (const f of fields) {
    if (f.readOnly) continue;
    const v = values[f.key];
    if (v === undefined || String(v).trim() === "") { out[f.key] = undefined; continue; }
    out[f.key] = f.type === "number" ? Number(v) : String(v).trim();
  }
  return out;
}

/** A multiselect value: "a, b" -> ["a", "b"]. */
export const splitList = (v: unknown): string[] => String(v ?? "").split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);

export function isDirty(fields: readonly FieldDef[], initial: Values, current: Values): boolean {
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
  return fields.some(f => s(initial[f.key]) !== s(current[f.key]));
}

export function valuesOf(row: Partial<Row>): Values {
  const rest: Values = { ...row };
  delete rest.id;
  return rest;
}
