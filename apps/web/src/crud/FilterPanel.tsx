/** Advanced filter side panel: one control per filterable field (contains, equals, numeric or date range). */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { AdvancedFilter } from "../engine/grid";
import type { EntityDef, FieldDef } from "../engine/types";

type Draft = Record<string, { value?: string; from?: string; to?: string }>;

const opFor = (f: FieldDef): AdvancedFilter["op"] => f.filter === "select" ? "eq" : f.filter === "text" ? "contains" : "between";

export function toDraft(filters: readonly AdvancedFilter[]): Draft {
  return Object.fromEntries(filters.map(f => [f.key, { value: f.value, from: f.from, to: f.to }]));
}

export function fromDraft(entity: EntityDef, draft: Draft): AdvancedFilter[] {
  return entity.fields.filter(f => f.filter).flatMap(f => {
    const d = draft[f.key];
    if (!d || (!d.value && !d.from && !d.to)) return [];
    return [{ key: f.key, op: opFor(f), value: d.value || undefined, from: d.from || undefined, to: d.to || undefined }];
  });
}

export function describeFilter(entity: EntityDef, f: AdvancedFilter): string {
  const label = entity.fields.find(x => x.key === f.key)?.label ?? f.key;
  if (f.op === "contains") return `${label} contains "${f.value}"`;
  if (f.op === "eq") return `${label} = ${f.value}`;
  if (f.from && f.to) return `${label} ${f.from} to ${f.to}`;
  return f.from ? `${label} from ${f.from}` : `${label} up to ${f.to}`;
}

export function FilterPanel({ entity, filters, onApply, onClose }: { entity: EntityDef; filters: readonly AdvancedFilter[]; onApply(f: AdvancedFilter[]): void; onClose(): void }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(filters));
  const set = (key: string, part: "value" | "from" | "to", v: string) => setDraft(d => ({ ...d, [key]: { ...d[key], [part]: v } }));
  const fields = entity.fields.filter(f => f.filter);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer narrow" role="dialog" aria-modal="true" aria-label="Advanced filters">
        <header className="drawer-head">
          <h2>Advanced filters</h2>
          <span className="grow" />
          <button className="icon-btn" aria-label="Close filters" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="drawer-body">
          {fields.map(f => {
            const d = draft[f.key] ?? {};
            const inputType = f.filter === "date" ? "date" : f.filter === "range" ? "number" : "text";
            return (
              <fieldset key={f.key} className="fgroup">
                <legend>{f.label}</legend>
                {f.filter === "select" ? (
                  <select value={d.value ?? ""} onChange={e => set(f.key, "value", e.target.value)}>
                    <option value="">Any</option>
                    {f.options?.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.filter === "text" ? (
                  <input placeholder="Contains…" value={d.value ?? ""} onChange={e => set(f.key, "value", e.target.value)} />
                ) : (
                  <div className="range">
                    <input type={inputType} aria-label={`${f.label} from`} placeholder="From" value={d.from ?? ""} onChange={e => set(f.key, "from", e.target.value)} />
                    <span className="muted">to</span>
                    <input type={inputType} aria-label={`${f.label} to`} placeholder="To" value={d.to ?? ""} onChange={e => set(f.key, "to", e.target.value)} />
                  </div>
                )}
              </fieldset>
            );
          })}
        </div>
        <footer className="drawer-foot">
          <button className="btn neutral" onClick={() => setDraft({})}>Clear all</button>
          <span className="grow" />
          <button className="btn neutral" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={() => { onApply(fromDraft(entity, draft)); onClose(); }}>Apply filters</button>
        </footer>
      </aside>
    </div>
  );
}
