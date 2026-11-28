/**
 * Record drawer (M01.4): create, edit or view one record without leaving the grid.
 * Fixed action bar: Delete on the left, Cancel / Save and new / Save on the right.
 * Keys: Ctrl+S saves, Esc cancels (asks first when there are unsaved changes).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Lock, X } from "lucide-react";
import { isDirty, normalize, splitList, validate, valuesOf, type Values } from "../engine/form";
import type { EntityDef, Row } from "../engine/types";
import { UNSAVED, useConfirm } from "../shell/common";
import { emitSignal } from "../guide/Assistant";

export type DrawerMode = "create" | "edit" | "view";

interface Props {
  entity: EntityDef;
  mode: DrawerMode;
  row?: Row;
  position?: { index: number; total: number };
  onMove(delta: -1 | 1): void;
  onSave(values: Values, id: string | undefined): void;
  onSaveAndNew(values: Values, id: string | undefined): void;
  onDelete(row: Row): void;
  onClose(): void;
  onDirtyChange(dirty: boolean): void;
  /** Extra read-only section under the form, for example the correlated endpoints of a subnet. */
  extra?: (row: Row) => ReactNode;
}

export function RecordDrawer({ entity, mode, row, position, onMove, onSave, onSaveAndNew, onDelete, onClose, onDirtyChange, extra }: Props) {
  const initial = useRef<Values>(row ? valuesOf(row) : entity.blank());
  const [values, setValues] = useState<Values>(initial.current);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const confirm = useConfirm();
  const readOnly = mode === "view";
  const dirty = !readOnly && isDirty(entity.fields, initial.current, values);
  const firstField = useRef<HTMLElement | null>(null);

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { firstField.current?.focus(); }, []);

  const guard = useCallback(async (action: () => void) => {
    if (!dirty) { action(); return; }
    if (await confirm(UNSAVED)) { emitSignal({ kind: "abandon", target: "record" }); action(); }
  }, [dirty, confirm]);

  const submit = useCallback((andNew: boolean) => {
    if (readOnly) return;
    const errs = validate(entity.fields, values);
    setErrors(errs);
    if (Object.keys(errs).length) {
      const firstBad = entity.fields.find(f => errs[f.key]);
      if (firstBad) document.getElementById(`fld-${firstBad.key}`)?.focus();
      return;
    }
    const clean = normalize(entity.fields, values);
    if (andNew) onSaveAndNew(clean, mode === "edit" ? row?.id : undefined);
    else onSave(clean, mode === "edit" ? row?.id : undefined);
  }, [readOnly, entity.fields, values, onSave, onSaveAndNew, mode, row?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); submit(false); }
      else if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); void guard(onClose); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submit, guard, onClose]);

  const title = mode === "create" ? `New ${entity.singular}` : row ? entity.titleOf(row) : entity.singular;

  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) void guard(onClose); }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" data-tour="record">
        <header className="drawer-head">
          <div className="drawer-title">
            <span className="eyebrow">{mode === "create" ? "Add" : mode === "edit" ? "Edit" : "View"} · {entity.singular}</span>
            <h2 id="drawer-title">{title}</h2>
          </div>
          <span className="grow" />
          {position && mode !== "create" && (
            <nav className="recnav" aria-label="Record navigation" data-tour="record-nav">
              <button className="btn neutral sm" disabled={position.index <= 0} onClick={() => void guard(() => onMove(-1))}><ChevronLeft size={15} /> Previous</button>
              <span className="muted">{position.index + 1} of {position.total}</span>
              <button className="btn neutral sm" disabled={position.index >= position.total - 1} onClick={() => void guard(() => onMove(1))}>Next <ChevronRight size={15} /></button>
            </nav>
          )}
          <button className="icon-btn" aria-label="Close" onClick={() => void guard(onClose)}><X size={18} /></button>
        </header>

        {readOnly && (
          <p className="notice"><Lock size={14} /> {entity.readOnlyReason ? entity.readOnlyReason : entity.readOnly
            ? "Read-only: this data is imported from the customer's platform. SyNECC v1 never writes back to platforms."
            : "Read-only: your role can view but not change this record."}</p>
        )}

        <form className="drawer-body" onSubmit={e => { e.preventDefault(); submit(false); }} noValidate>
          {entity.fields.map((f, i) => {
            const v = values[f.key];
            const common = {
              id: `fld-${f.key}`,
              disabled: readOnly || f.readOnly,
              "aria-invalid": errors[f.key] ? true : undefined,
              "aria-describedby": errors[f.key] ? `err-${f.key}` : f.help ? `help-${f.key}` : undefined,
              ref: i === 0 ? (el: HTMLElement | null) => { firstField.current = el; } : undefined
            };
            const set = (val: string) => setValues(p => ({ ...p, [f.key]: val }));
            return (
              <div key={f.key} className={`field ${f.type === "textarea" || f.type === "multiselect" ? "wide" : ""}`} data-tour={`field-${f.key}`}>
                <label id={`lbl-${f.key}`} htmlFor={f.type === "multiselect" ? undefined : common.id}>{f.label}{f.required && !readOnly && !f.readOnly && <span className="req" aria-hidden="true"> *</span>}</label>
                {f.type === "multiselect" ? (
                  <div className="checks" role="group" aria-labelledby={`lbl-${f.key}`} id={common.id}>
                    {f.options?.map(o => {
                      const on = splitList(v).includes(o);
                      return (
                        <label key={o} className={`check ${on ? "on" : ""}`}>
                          <input type="checkbox" checked={on} disabled={common.disabled}
                            onChange={e => set((f.options ?? []).filter(x => (x === o ? e.target.checked : splitList(v).includes(x))).join(", "))} />
                          {f.optionLabels?.[o] ?? o}
                        </label>
                      );
                    })}
                  </div>
                ) : f.type === "select" ? (
                  <select {...common} value={v === undefined ? "" : String(v)} onChange={e => set(e.target.value)}>
                    <option value="">{f.required ? "Choose…" : "None"}</option>
                    {f.options?.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea {...common} rows={3} value={v === undefined ? "" : String(v)} onChange={e => set(e.target.value)} />
                ) : (
                  <input {...common} className={f.mono ? "mono" : undefined}
                    type={f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "email" ? "email" : f.type === "password" ? "password" : "text"}
                    autoComplete={f.type === "password" ? "new-password" : undefined}
                    value={v === undefined ? "" : String(v)} onChange={e => set(e.target.value)} />
                )}
                {errors[f.key] ? <span id={`err-${f.key}`} className="ferr">{errors[f.key]}</span>
                  : f.help ? <span id={`help-${f.key}`} className="fhelp">{f.help}</span> : null}
              </div>
            );
          })}
          <button type="submit" hidden />
          {row && extra && <div className="field wide drawer-extra" data-tour="record-extra">{extra(row)}</div>}
        </form>

        <footer className="drawer-foot" data-tour="record-actions">
          {mode === "edit" && row && <button className="btn danger-ghost" onClick={() => onDelete(row)}>Delete</button>}
          <span className="grow" />
          {dirty && <span className="muted small">Unsaved changes</span>}
          {readOnly ? (
            <button className="btn neutral" onClick={onClose}>Close <kbd>Esc</kbd></button>
          ) : (
            <>
              <button className="btn neutral" onClick={() => void guard(onClose)}>Cancel <kbd>Esc</kbd></button>
              <button className="btn secondary" onClick={() => submit(true)}>Save and new</button>
              <button className="btn primary" onClick={() => submit(false)} data-tour="save">Save <kbd>Ctrl+S</kbd></button>
            </>
          )}
        </footer>
      </aside>
    </div>
  );
}
