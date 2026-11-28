/** Smart data grid (M01.4): quick search, column filters, sorting, paging, density, selection and row actions. */
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Eye, Filter, Pencil, Trash2 } from "lucide-react";
import type { GridQuery, GridResult, PageSize } from "../engine/grid";
import { PAGE_SIZES, nextSort } from "../engine/grid";
import type { EntityDef, FieldDef, Row } from "../engine/types";

export type Density = "compact" | "comfortable";

interface Props {
  entity: EntityDef;
  result: GridResult;
  query: GridQuery;
  setQuery(q: GridQuery): void;
  showColumnFilters: boolean;
  density: Density;
  selected: ReadonlySet<string>;
  setSelected(s: Set<string>): void;
  canEdit: boolean;
  onOpen(row: Row): void;
  onDelete(row: Row): void;
}

function cellText(row: Row, f: FieldDef): string {
  const v = row[f.key];
  if (v === undefined || v === "") return "";
  return f.unit ? `${v}${f.unit}` : String(v);
}

function Cell({ row, field }: { row: Row; field: FieldDef }) {
  const text = cellText(row, field);
  if (field.key === "health") {
    const tone = text === "Critical" ? "crit" : text === "Warning" ? "warn" : text === "Info" ? "info" : "good";
    return <span className={`pill ${tone}`}>{text}</span>;
  }
  if (field.key === "status" || field.key === "dnssec") {
    const tone = (/active|in use|signed|^up$/i.test(text) && !/unsigned|inactive/i.test(text)) ? "good" : /conflict|disabled|inactive|^down$/i.test(text) ? "crit" : "warn";
    return <span className={`pill ${tone}`}>{text}</span>;
  }
  if (field.unit === "%" && typeof row[field.key] === "number") {
    const n = Number(row[field.key]);
    return <span className="meter" title={text}><span style={{ width: `${Math.min(100, n)}%` }} className={n >= 90 ? "crit" : n >= 75 ? "warn" : "good"} /><em>{text}</em></span>;
  }
  return <span className={field.mono ? "mono" : undefined}>{text}</span>;
}

export function DataGrid({ entity, result, query, setQuery, showColumnFilters, density, selected, setSelected, canEdit, onOpen, onDelete }: Props) {
  const cols = entity.fields.filter(f => f.inGrid !== false);
  const pageIds = result.pageRows.map(r => r.id);
  const allOnPage = pageIds.length > 0 && pageIds.every(id => selected.has(id));
  const someOnPage = pageIds.some(id => selected.has(id));

  const toggleAll = () => {
    const next = new Set(selected);
    if (allOnPage) pageIds.forEach(id => next.delete(id)); else pageIds.forEach(id => next.add(id));
    setSelected(next);
  };
  const toggle = (id: string) => { const next = new Set(selected); if (next.has(id)) next.delete(id); else next.add(id); setSelected(next); };
  const first = result.total === 0 ? 0 : (result.page - 1) * query.pageSize + 1;
  const last = Math.min(result.total, result.page * query.pageSize);

  return (
    <div className="grid-card" data-tour="grid">
      <div className={`grid-scroll ${density}`}>
        <table className="dgrid">
          <thead>
            <tr>
              <th className="sel"><input type="checkbox" aria-label="Select all rows on this page" checked={allOnPage} ref={el => { if (el) el.indeterminate = !allOnPage && someOnPage; }} onChange={toggleAll} /></th>
              {cols.map(f => {
                const sorted = query.sort?.key === f.key ? query.sort.dir : undefined;
                return (
                  <th key={f.key} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}>
                    <button className="th-btn" onClick={() => setQuery({ ...query, sort: nextSort(query.sort, f.key), page: 1 })}>
                      {f.label}{sorted === "asc" ? <ArrowUp size={13} /> : sorted === "desc" ? <ArrowDown size={13} /> : null}
                    </button>
                  </th>
                );
              })}
              <th className="actions-col"><span className="sr-only">Actions</span></th>
            </tr>
            {showColumnFilters && (
              <tr className="filter-row">
                <th className="sel"><Filter size={13} aria-hidden="true" /></th>
                {cols.map(f => (
                  <th key={f.key}>
                    <input aria-label={`Filter ${f.label}`} placeholder="Filter" value={query.columnFilters[f.key] ?? ""}
                      onChange={e => setQuery({ ...query, columnFilters: { ...query.columnFilters, [f.key]: e.target.value }, page: 1 })} />
                  </th>
                ))}
                <th />
              </tr>
            )}
          </thead>
          <tbody>
            {result.pageRows.map(row => (
              <tr key={row.id} className={selected.has(row.id) ? "picked" : undefined} onDoubleClick={() => onOpen(row)} data-tour="grid-row">
                <td className="sel"><input type="checkbox" aria-label={`Select ${entity.titleOf(row)}`} checked={selected.has(row.id)} onChange={() => toggle(row.id)} /></td>
                {cols.map(f => <td key={f.key}><Cell row={row} field={f} /></td>)}
                <td className="actions-col" data-tour="row-actions">
                  {canEdit
                    ? <button className="icon-btn" title="Edit" aria-label={`Edit ${entity.titleOf(row)}`} onClick={() => onOpen(row)}><Pencil size={15} /></button>
                    : <button className="icon-btn" title="View" aria-label={`View ${entity.titleOf(row)}`} onClick={() => onOpen(row)}><Eye size={15} /></button>}
                  {canEdit && <button className="icon-btn danger" title="Delete" aria-label={`Delete ${entity.titleOf(row)}`} onClick={() => onDelete(row)}><Trash2 size={15} /></button>}
                </td>
              </tr>
            ))}
            {result.total === 0 && <tr><td colSpan={cols.length + 2} className="empty">No {entity.plural} match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pager" data-tour="pager">
        <span className="muted">{first}–{last} of {result.total}</span>
        <label className="muted">Rows per page{" "}
          <select value={query.pageSize} onChange={e => setQuery({ ...query, pageSize: Number(e.target.value) as PageSize, page: 1 })}>
            {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <span className="grow" />
        <button className="icon-btn" aria-label="Previous page" disabled={result.page <= 1} onClick={() => setQuery({ ...query, page: result.page - 1 })}><ChevronLeft size={16} /></button>
        <span className="muted">Page {result.page} of {result.pageCount}</span>
        <button className="icon-btn" aria-label="Next page" disabled={result.page >= result.pageCount} onClick={() => setQuery({ ...query, page: result.page + 1 })}><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}
