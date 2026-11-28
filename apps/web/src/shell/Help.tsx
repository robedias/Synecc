/**
 * In-app help (catalogue M20.2 indexed help, M20.3 guides). Content comes from the module catalogue, the single
 * source of truth, so the help always matches the build panel and the user guide.
 * - Help drawer (F1 or the ? button): help for the current screen, then a searchable index of every topic.
 * - Help centre screen: the same index full page, grouped by module.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, X } from "lucide-react";
import catalog from "../../../../docs/catalog/synecc-catalog.json";
import { locate, type ModuleContext } from "../engine/nav";

interface Topic { moduleId: string; moduleName: string; id: string; name: string; stage: string; help: string; functions: string[] }

const TOPICS: Topic[] = catalog.modules.flatMap(m => m.submodules.map(s => ({
  moduleId: m.id, moduleName: m.name, id: s.id, name: s.name, stage: s.stage, help: s.help, functions: s.functions
})));
const BY_ID = new Map(TOPICS.map(t => [t.id, t]));
const isLive = (stage: string) => ["Built", "Tested", "Documented"].includes(stage);

export function searchHelp(query: string, topics: readonly Topic[] = TOPICS): Topic[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...topics];
  return topics.filter(t => {
    const hay = `${t.id} ${t.moduleName} ${t.name} ${t.help} ${t.functions.join(" ")}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

function TopicCard({ t, highlight }: { t: Topic; highlight?: boolean }) {
  return (
    <article className={`help-topic ${highlight ? "current" : ""}`} id={`help-${t.id}`}>
      <header>
        <span className="mono muted">{t.id}</span> <strong>{t.name}</strong>
        <span className={`pill ${isLive(t.stage) ? "good" : "info"}`}>{isLive(t.stage) ? "Available" : `Planned (${t.stage})`}</span>
      </header>
      <p>{t.help}</p>
      {highlight && t.functions.length > 0 && <ul className="small">{t.functions.map(f => <li key={f}>{f}</li>)}</ul>}
    </article>
  );
}

export function HelpDrawer({ contexts, screenId, onClose, onOpenCentre, tours }: { contexts: readonly ModuleContext[]; screenId: string; onClose(): void; onOpenCentre(): void; tours?: ReactNode }) {
  const at = locate(contexts, screenId);
  const current = at?.item.catalog ? BY_ID.get(at.item.catalog) : undefined;
  const [q, setQ] = useState("");
  const results = useMemo(() => searchHelp(q).filter(t => t.id !== current?.id).slice(0, 30), [q, current?.id]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer narrow help-drawer" role="dialog" aria-modal="true" aria-label="Help">
        <header className="drawer-head">
          <div className="drawer-title"><span className="eyebrow">Help</span><h2>{at?.item.label ?? "SyNECC"}</h2></div>
          <span className="grow" />
          <button className="icon-btn" aria-label="Close help" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="drawer-body help-body">
          {current ? <TopicCard t={current} highlight /> : <p className="muted">No help topic is linked to this screen yet.</p>}
          {tours && <div className="help-tours"><h3>Show me how</h3>{tours}</div>}
          <label className="search help-search">
            <input ref={input} type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search all help, for example 'grant', 'PTR' or 'export'" aria-label="Search help" />
          </label>
          {results.map(t => <TopicCard key={t.id} t={t} />)}
        </div>
        <footer className="drawer-foot">
          <span className="muted small">Press F1 on any screen.</span>
          <span className="grow" />
          <button className="btn neutral sm" onClick={onOpenCentre}><BookOpen size={15} /> Help centre</button>
        </footer>
      </aside>
    </div>
  );
}

export function HelpCentre() {
  const [q, setQ] = useState("");
  const [onlyLive, setOnlyLive] = useState(false);
  const results = useMemo(() => searchHelp(q).filter(t => !onlyLive || isLive(t.stage)), [q, onlyLive]);
  const modules = [...new Set(results.map(t => t.moduleId))];
  return (
    <section className="page help-centre">
      <h1>Help centre</h1>
      <p className="lead">Every SyNECC function, how to use it and whether it is available yet. The same text appears in the build panel and the user guide.</p>
      <div className="toolbar">
        <label className="search"><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search help…" aria-label="Search help" /></label>
        <label className="small"><input type="checkbox" checked={onlyLive} onChange={e => setOnlyLive(e.target.checked)} /> Only what is available now</label>
        <span className="muted small">{results.length} topic{results.length === 1 ? "" : "s"}</span>
      </div>
      {modules.map(mid => (
        <div key={mid} className="help-module">
          <h2><span className="mono muted">{mid}</span> {results.find(t => t.moduleId === mid)?.moduleName}</h2>
          {results.filter(t => t.moduleId === mid).map(t => <TopicCard key={t.id} t={t} />)}
        </div>
      ))}
    </section>
  );
}
