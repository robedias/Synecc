/** Global command palette (Ctrl+K): jump to any screen, record or action by typing a few words. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CornerDownLeft, FileText, Search, Zap } from "lucide-react";
import { searchCommands, type Command } from "../engine/nav";

export function CommandPalette({ commands, onRun, onClose }: { commands: readonly Command[]; onRun(c: Command): void; onClose(): void }) {
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchCommands(commands, q, 14), [commands, q]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setCursor(0); }, [q]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor(c => Math.min(results.length - 1, c + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor(c => Math.max(0, c - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const c = results[cursor]; if (c) onRun(c); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
  };

  return (
    <div className="scrim top" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <label className="palette-input">
          <Search size={17} aria-hidden="true" />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey} placeholder="Jump to a screen, record or action…"
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={results[cursor] ? `cmd-${cursor}` : undefined} />
          <kbd>Esc</kbd>
        </label>
        <ul id="palette-list" role="listbox">
          {results.map((c, i) => (
            <li key={`${c.kind}-${c.id}`} id={`cmd-${i}`} role="option" aria-selected={i === cursor} className={i === cursor ? "on" : ""}
              onMouseEnter={() => setCursor(i)} onMouseDown={e => { e.preventDefault(); onRun(c); }}>
              {c.kind === "action" ? <Zap size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
              <span className="cmd-label">{c.label}</span>
              <span className="cmd-hint">{c.hint}</span>
              {i === cursor && <CornerDownLeft size={14} aria-hidden="true" />}
            </li>
          ))}
          {results.length === 0 && <li className="empty">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
