/** Global command palette (Ctrl+K): jump to any screen, record or action by typing a few words. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CornerDownLeft, Database, FileText, Search, Zap } from "lucide-react";
import { searchCommands, type Command } from "../engine/nav";
import { emitSignal } from "../guide/Assistant";

/**
 * `remote` (signed in) searches the data itself on the server: IP, prefix, MAC, host and DNS names, sites, devices,
 * CMDB items, in every company and module the person may read (M01.3).
 */
export function CommandPalette({ commands, onRun, onClose, remote }: { commands: readonly Command[]; onRun(c: Command): void; onClose(): void; remote?: (q: string) => Promise<Command[]> }) {
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [found, setFound] = useState<{ q: string; items: Command[] }>({ q: "", items: [] });
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const local = useMemo(() => searchCommands(commands, q, found.items.length ? 6 : 14), [commands, q, found.items.length]);
  const results = useMemo(() => [...local, ...(found.q === q.trim() ? found.items : [])], [local, found, q]);
  useEffect(() => {
    const text = q.trim();
    if (!remote || text.length < 2) { setFound({ q: text, items: [] }); return; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      remote(text).then(items => { if (!cancelled) setFound({ q: text, items }); }, () => { if (!cancelled) setFound({ q: text, items: [] }); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q, remote]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setCursor(0); }, [q]);

  useEffect(() => {
    if (q.trim().length < 2 || results.length || searching) return;
    const t = setTimeout(() => emitSignal({ kind: "empty-search", target: "search" }), 1500);
    return () => clearTimeout(t);
  }, [q, results.length, searching]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor(c => Math.min(results.length - 1, c + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor(c => Math.max(0, c - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const c = results[cursor]; if (c) onRun(c); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
  };

  return (
    <div className="scrim top" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <label className="palette-input" data-tour="palette-input">
          <Search size={17} aria-hidden="true" />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey} placeholder={remote ? "Search an IP, prefix, MAC, name, site, device… or jump to a screen" : "Jump to a screen, record or action…"}
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={results[cursor] ? `cmd-${cursor}` : undefined} />
          <kbd>Esc</kbd>
        </label>
        <ul id="palette-list" role="listbox">
          {results.map((c, i) => (
            <li key={`${c.kind}-${c.id}`} id={`cmd-${i}`} role="option" aria-selected={i === cursor} className={i === cursor ? "on" : ""}
              onMouseEnter={() => setCursor(i)} onMouseDown={e => { e.preventDefault(); onRun(c); }}>
              {c.kind === "action" ? <Zap size={15} aria-hidden="true" /> : c.id.startsWith("hit:") ? <Database size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
              <span className="cmd-label">{c.label}</span>
              <span className="cmd-hint">{c.hint}</span>
              {i === cursor && <CornerDownLeft size={14} aria-hidden="true" />}
            </li>
          ))}
          {searching && <li className="empty">Searching the data…</li>}
          {results.length === 0 && !searching && <li className="empty">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
