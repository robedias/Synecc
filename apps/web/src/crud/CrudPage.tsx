/**
 * Standard CRUD page (M01.4): toolbar, smart data grid, floating bulk-action bar, advanced filters and record drawer.
 * The same page serves every record type; read-only entities (platform data in v1) only offer View and Export.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Download, FileSpreadsheet, Filter, Plus, Rows3, Rows4, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { applyQuery, emptyQuery, toCsv, type GridQuery } from "../engine/grid";
import type { Values } from "../engine/form";
import type { EntityDef, Row } from "../engine/types";
import { isString, useConfirm, useExcelExport, useOpenRequest, useRecordClose, useStored, useToast } from "../shell/common";
import { newId } from "../demo/data";
import { emitSignal } from "../guide/Assistant";
import { DataGrid, type Density } from "./DataGrid";
import { FilterPanel, describeFilter } from "./FilterPanel";
import { RecordDrawer, type DrawerMode } from "./RecordDrawer";

interface Props {
  entity: EntityDef;
  rows: readonly Row[];
  setRows(update: (rows: Row[]) => Row[]): void;
  /** Role allows changing SyNECC's own records (governance). Platform data stays read-only regardless. */
  roleCanEdit: boolean;
  title: string;
  description: string;
  onRecordTitle(title: string | undefined): void;
  onDirtyChange(dirty: boolean): void;
  /** Request from the command palette: open a record or start a new one. */
  request?: { kind: "open"; id: string; nonce: number } | { kind: "new"; nonce: number };
  /** Server-backed operations. When given, changes go through them and the list is refreshed from the server. */
  ops?: CrudOps;
  loading?: boolean;
  /** Extra section in the record drawer. */
  extra?: (row: Row) => ReactNode;
}

export interface CrudOps {
  create(values: Values): Promise<Row>;
  update(id: string, values: Values, current: Row): Promise<Row>;
  remove(ids: readonly string[]): Promise<void>;
  setStatus?(ids: readonly string[], status: string): Promise<void>;
}

type DrawerState = { mode: DrawerMode; id?: string; nonce: number } | null;

const isDensity = (v: unknown): v is Density => v === "compact" || v === "comfortable";

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CrudPage({ entity, rows, setRows, roleCanEdit, title, description, onRecordTitle, onDirtyChange, request, ops, loading, extra }: Props) {
  const canEdit = roleCanEdit && !entity.readOnly;
  const [query, setQuery] = useState<GridQuery>(() => emptyQuery(25));
  const [density, setDensity] = useStored<Density>("synecc.grid.density", "compact", isDensity);
  const [colFilters, setColFilters] = useStored<string>("synecc.grid.colfilters", "off", isString);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bulkStatus, setBulkStatus] = useState("");
  const confirm = useConfirm();
  const toast = useToast();
  const excel = useExcelExport();
  const exportExcel = async (list: readonly Row[], suffix: string) => {
    if (!excel) return;
    const cols = entity.fields.filter(f => f.type !== "password").map(f => ({ key: f.key, label: f.label, type: f.type === "number" ? (f.unit === "%" ? "percent" as const : "number" as const) : f.type === "date" ? "date" as const : "text" as const }));
    try {
      await excel(`${title} (${suffix})`, cols, list.map(r => Object.fromEntries(cols.map(c => [c.key, r[c.key] ?? null])) as Record<string, string | number | null>));
      toast(`Exported ${list.length} ${list.length === 1 ? entity.singular : entity.plural} to Excel.`, "info");
    } catch (e) { toast(e instanceof Error ? e.message : "Excel export failed", "crit"); }
  };

  const result = useMemo(() => applyQuery(rows, entity.fields, query), [rows, entity.fields, query]);
  // A search that finds nothing for a while is a sign of difficulty (assistant, M25.3).
  useEffect(() => {
    if (!query.search.trim() || result.total > 0 || !rows.length) return;
    const t = setTimeout(() => emitSignal({ kind: "empty-search", target: "grid-search" }), 1500);
    return () => clearTimeout(t);
  }, [query.search, result.total, rows.length]);
  const current = drawer?.id ? rows.find(r => r.id === drawer.id) : undefined;
  const index = current ? result.all.findIndex(r => r.id === current.id) : -1;

  // Selection only keeps rows that still exist.
  useEffect(() => {
    setSelected(s => { const ids = new Set(rows.map(r => r.id)); const n = new Set([...s].filter(id => ids.has(id))); return n.size === s.size ? s : n; });
  }, [rows]);

  useEffect(() => { onRecordTitle(drawer ? (current ? entity.titleOf(current) : `New ${entity.singular}`) : undefined); }, [drawer, current, entity, onRecordTitle]);
  useEffect(() => { if (!drawer) onDirtyChange(false); }, [drawer, onDirtyChange]);

  const openNew = useCallback(() => { if (canEdit) setDrawer({ mode: "create", nonce: Date.now() }); }, [canEdit]);
  const open = (row: Row) => setDrawer({ mode: canEdit ? "edit" : "view", id: row.id, nonce: Date.now() });

  useEffect(() => {
    if (!request) return;
    if (request.kind === "new") openNew();
    else setDrawer({ mode: canEdit ? "edit" : "view", id: request.id, nonce: request.nonce });
    // Only react to a new request (its nonce), not to role changes.
  }, [request?.nonce]);

  // The breadcrumb asked to go back to the list (unsaved changes were already confirmed by the shell).
  const closeSignal = useRecordClose();
  const [seenClose, setSeenClose] = useState(closeSignal);
  useEffect(() => { if (closeSignal !== seenClose) { setSeenClose(closeSignal); setDrawer(null); } }, [closeSignal, seenClose]);

  // A record found by the global search (Ctrl+K) opens as soon as its row is loaded.
  const openReq = useOpenRequest();
  const [doneOpen, setDoneOpen] = useState<number | undefined>();
  useEffect(() => {
    if (!openReq || openReq.entity !== entity.id || doneOpen === openReq.nonce) return;
    if (rows.some(r => r.id === openReq.id)) { setDoneOpen(openReq.nonce); setDrawer({ mode: canEdit ? "edit" : "view", id: openReq.id, nonce: Date.now() }); }
  }, [openReq, rows, entity.id, doneOpen, canEdit]);

  // Alt+N: new record (only when nothing else is open).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "n" && !drawer && !filtersOpen) { e.preventDefault(); openNew(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, filtersOpen, openNew]);

  const failed = (e: unknown) => { toast(e instanceof Error ? e.message : "The change could not be saved.", "crit"); };

  const save = async (values: Values, id: string | undefined): Promise<Row | undefined> => {
    try {
      let saved: Row;
      if (ops) {
        const current = id ? rows.find(r => r.id === id) : undefined;
        saved = id && current ? await ops.update(id, values, current) : await ops.create(values);
      } else {
        saved = { ...values, id: id ?? newId(entity.id.slice(0, 3)) };
        setRows(rs => id ? rs.map(r => r.id === id ? saved : r) : [saved, ...rs]);
      }
      toast(`${entity.titleOf(saved)} saved.`);
      return saved;
    } catch (e) { failed(e); return undefined; }
  };

  const remove = async (targets: Row[]) => {
    if (!canEdit || !targets.length) return false;
    const many = targets.length > 1;
    const ok = await confirm({
      title: many ? `Delete ${targets.length} ${entity.plural}?` : `Delete ${entity.titleOf(targets[0] as Row)}?`,
      body: entity.impactOf?.(targets) ?? "This cannot be undone.",
      acknowledge: "I understand the impact of this deletion.",
      confirmLabel: many ? `Delete ${targets.length}` : "Delete",
      danger: true
    });
    if (!ok) return false;
    const ids = new Set(targets.map(t => t.id));
    if (ops) { try { await ops.remove([...ids]); } catch (e) { failed(e); return false; } }
    else setRows(rs => rs.filter(r => !ids.has(r.id)));
    toast(many ? `${targets.length} ${entity.plural} deleted.` : `${entity.titleOf(targets[0] as Row)} deleted.`, "warn");
    return true;
  };

  const selectedRows = rows.filter(r => selected.has(r.id));
  const statusField = entity.statusField ? entity.fields.find(f => f.key === entity.statusField) : undefined;
  const exportRows = (list: readonly Row[], suffix: string) => {
    download(`synecc-${entity.id}-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(list, entity.fields));
    toast(`Exported ${list.length} ${list.length === 1 ? entity.singular : entity.plural} to CSV.`, "info");
  };

  return (
    <section className="page">
      <header className="page-head" data-tour="page-title">
        <div>
          <h1>{title}</h1>
          <p className="lead">{description}</p>
        </div>
        <span className="grow" />
        {entity.readOnly
          ? <span className="badge ro" title={entity.readOnlyReason ?? "SyNECC v1 is read-only towards customer platforms"}>{entity.readOnlyReason ? "Read-only" : "Read-only · imported"}</span>
          : canEdit && <button className="btn primary" onClick={openNew} title="Alt+N" data-tour="add"><Plus size={16} /> Add {entity.singular} <kbd>Alt+N</kbd></button>}
      </header>

      <div className="toolbar">
        <label className="search" data-tour="grid-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" placeholder={`Search ${entity.plural}…`} aria-label={`Search ${entity.plural}`} value={query.search}
            onChange={e => setQuery({ ...query, search: e.target.value, page: 1 })} />
        </label>
        <button className={`btn neutral sm ${colFilters === "on" ? "on" : ""}`} aria-pressed={colFilters === "on"} onClick={() => setColFilters(colFilters === "on" ? "off" : "on")} data-tour="column-filters"><Filter size={15} /> Column filters</button>
        <button className="btn neutral sm" onClick={() => setFiltersOpen(true)} data-tour="advanced-filters"><SlidersHorizontal size={15} /> Advanced{query.advanced.length ? ` (${query.advanced.length})` : ""}</button>
        <span className="grow" />
        <div className="seg" role="group" aria-label="Row density" data-tour="density">
          <button className={density === "compact" ? "on" : ""} aria-pressed={density === "compact"} onClick={() => setDensity("compact")} title="Compact"><Rows4 size={15} /><span className="sr-only">Compact</span></button>
          <button className={density === "comfortable" ? "on" : ""} aria-pressed={density === "comfortable"} onClick={() => setDensity("comfortable")} title="Comfortable"><Rows3 size={15} /><span className="sr-only">Comfortable</span></button>
        </div>
        <button className="btn neutral sm" onClick={() => exportRows(result.all, "filtered")} title="Download the filtered rows as CSV" data-tour="export-csv"><Download size={15} /> CSV</button>
        {excel && <button className="btn neutral sm" onClick={() => void exportExcel(result.all, "filtered")} title="Download the filtered rows as an Excel workbook" data-tour="export-excel"><FileSpreadsheet size={15} /> Excel</button>}
      </div>

      {query.advanced.length > 0 && (
        <div className="chips">
          {query.advanced.map(f => (
            <span key={f.key} className="chip">{describeFilter(entity, f)}
              <button aria-label="Remove filter" onClick={() => setQuery({ ...query, advanced: query.advanced.filter(x => x.key !== f.key), page: 1 })}><X size={12} /></button>
            </span>
          ))}
          <button className="link" onClick={() => setQuery({ ...query, advanced: [], page: 1 })}>Clear all</button>
        </div>
      )}

      {loading && <p className="muted small">Loading…</p>}
      <DataGrid entity={entity} result={result} query={query} setQuery={setQuery} showColumnFilters={colFilters === "on"} density={density}
        selected={selected} setSelected={setSelected} canEdit={canEdit} onOpen={open} onDelete={row => void remove([row])} />

      {selected.size > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions" data-tour="bulk-bar">
          <strong>{selected.size} selected</strong>
          <button className="btn neutral sm" onClick={() => exportRows(selectedRows, "selected")}><Download size={15} /> Export CSV</button>
          {excel && <button className="btn neutral sm" onClick={() => void exportExcel(selectedRows, "selected")}><FileSpreadsheet size={15} /> Excel</button>}
          {canEdit && statusField?.options && (!ops || ops.setStatus) && (
            <label className="bulk-status">Change status
              <select value={bulkStatus} onChange={e => {
                const v = e.target.value; setBulkStatus("");
                if (!v || !entity.statusField) return;
                const key = entity.statusField;
                const count = selected.size;
                const done = () => toast(`Status set to ${v} on ${count} ${entity.plural}.`);
                if (ops?.setStatus) void ops.setStatus([...selected], v).then(done, failed);
                else if (!ops) { setRows(rs => rs.map(r => selected.has(r.id) ? { ...r, [key]: v } : r)); done(); }
              }}>
                <option value="">Choose…</option>
                {statusField.options.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          )}
          {canEdit && <button className="btn danger sm" onClick={() => void remove(selectedRows).then(ok => { if (ok) setSelected(new Set()); })}><Trash2 size={15} /> Delete selected</button>}
          <button className="link" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      {filtersOpen && <FilterPanel entity={entity} filters={query.advanced} onApply={advanced => setQuery({ ...query, advanced, page: 1 })} onClose={() => setFiltersOpen(false)} />}

      {drawer && (
        <RecordDrawer key={`${drawer.mode}-${drawer.id ?? "new"}-${drawer.nonce}`} entity={entity} mode={drawer.mode} row={current}
          position={index >= 0 ? { index, total: result.all.length } : undefined}
          onMove={delta => { const next = result.all[index + delta]; if (next) setDrawer({ ...drawer, id: next.id, nonce: Date.now() }); }}
          onSave={(values, id) => void save(values, id).then(saved => { if (saved) setDrawer({ mode: "edit", id: saved.id, nonce: Date.now() }); })}
          onSaveAndNew={(values, id) => void save(values, id).then(saved => { if (saved) setDrawer({ mode: "create", nonce: Date.now() }); })}
          onDelete={row => void remove([row]).then(ok => { if (ok) setDrawer(null); })}
          onClose={() => setDrawer(null)}
          onDirtyChange={onDirtyChange} extra={extra} />
      )}
    </section>
  );
}
