/**
 * Collapsible sidebar (M01.1): favorites and recents pinned on top, accordion groups below.
 * Collapsed, it shows icons only and opens a floating submenu on hover or keyboard focus.
 */
import { useState } from "react";
import { ChevronDown, ChevronRight, Clock, PanelLeftClose, PanelLeftOpen, Star } from "lucide-react";
import { locate, type ModuleContext } from "../engine/nav";
import { Icon } from "./common";

interface Props {
  contexts: readonly ModuleContext[];
  context: ModuleContext;
  active: string;
  collapsed: boolean;
  setCollapsed(v: boolean): void;
  openGroups: readonly string[];
  setOpenGroups(v: string[]): void;
  favorites: readonly string[];
  recents: readonly string[];
  onToggleFavorite(id: string): void;
  onNavigate(id: string): void;
}

interface Pop { id: string; title: string; items: { id: string; label: string }[]; top: number }

export function Sidebar({ contexts, context, active, collapsed, setCollapsed, openGroups, setOpenGroups, favorites, recents, onToggleFavorite, onNavigate }: Props) {
  const [pop, setPop] = useState<Pop | null>(null);
  const label = (id: string) => locate(contexts, id)?.item.label ?? id;
  const pinned = favorites.map(id => ({ id, label: label(id) }));
  const recent = recents.filter(id => !favorites.includes(id)).map(id => ({ id, label: label(id) }));

  const showPop = (p: Omit<Pop, "top">, el: HTMLElement) => { if (collapsed) setPop({ ...p, top: el.getBoundingClientRect().top }); };
  const toggleGroup = (id: string) => setOpenGroups(openGroups.includes(id) ? openGroups.filter(g => g !== id) : [...openGroups, id]);

  const item = (id: string, text: string, indent = true) => (
    <li key={id} className={`nav-item ${id === active ? "on" : ""} ${indent ? "indent" : ""}`}>
      <button className="nav-link" aria-current={id === active ? "page" : undefined} onClick={() => onNavigate(id)}>{text}</button>
      <button className={`star ${favorites.includes(id) ? "pinned" : ""}`} aria-label={favorites.includes(id) ? `Unpin ${text}` : `Pin ${text} to favorites`}
        aria-pressed={favorites.includes(id)} onClick={() => onToggleFavorite(id)}><Star size={13} /></button>
    </li>
  );

  return (
    <nav data-tour="sidebar" className={`sidebar ${collapsed ? "collapsed" : ""}`} aria-label={`${context.label} menu`} onMouseLeave={() => setPop(null)}>
      <div className="side-scroll">
        {(pinned.length > 0 || recent.length > 0) && (
          <div className="quick" data-tour="favorites">
            {pinned.length > 0 && (
              <section>
                <button className="side-head" onMouseEnter={e => showPop({ id: "fav", title: "Favorites", items: pinned }, e.currentTarget)} onFocus={e => showPop({ id: "fav", title: "Favorites", items: pinned }, e.currentTarget)}>
                  <Star size={16} aria-hidden="true" /><span className="lbl">Favorites</span>
                </button>
                {!collapsed && <ul>{pinned.map(p => item(p.id, p.label))}</ul>}
              </section>
            )}
            {recent.length > 0 && (
              <section>
                <button className="side-head" onMouseEnter={e => showPop({ id: "rec", title: "Recent", items: recent }, e.currentTarget)} onFocus={e => showPop({ id: "rec", title: "Recent", items: recent }, e.currentTarget)}>
                  <Clock size={16} aria-hidden="true" /><span className="lbl">Recent</span>
                </button>
                {!collapsed && <ul>{recent.map(p => item(p.id, p.label))}</ul>}
              </section>
            )}
          </div>
        )}

        <ul className="groups">
          {context.groups.map(g => {
            const isOpen = openGroups.includes(g.id) || g.items.some(i => i.id === active);
            const hasActive = g.items.some(i => i.id === active);
            return (
              <li key={g.id} className={`group ${hasActive ? "has-active" : ""}`}>
                <button className="side-head" aria-expanded={collapsed ? undefined : isOpen} onClick={() => collapsed ? onNavigate(g.items[0]?.id ?? active) : toggleGroup(g.id)}
                  onMouseEnter={e => showPop({ id: g.id, title: g.label, items: g.items.map(i => ({ id: i.id, label: i.label })) }, e.currentTarget)}
                  onFocus={e => showPop({ id: g.id, title: g.label, items: g.items.map(i => ({ id: i.id, label: i.label })) }, e.currentTarget)}>
                  <Icon name={g.icon} size={16} /><span className="lbl">{g.label}</span>
                  {!collapsed && (isOpen ? <ChevronDown size={14} className="chev" /> : <ChevronRight size={14} className="chev" />)}
                </button>
                {!collapsed && isOpen && <ul>{g.items.map(i => item(i.id, i.label))}</ul>}
              </li>
            );
          })}
        </ul>
      </div>

      <button className="collapse" data-tour="sidebar-collapse" onClick={() => { setCollapsed(!collapsed); setPop(null); }} aria-label={collapsed ? "Expand menu" : "Collapse menu"} title={collapsed ? "Expand menu" : "Collapse menu"}>
        {collapsed ? <PanelLeftOpen size={16} /> : <><PanelLeftClose size={16} /><span className="lbl">Collapse</span></>}
      </button>

      {collapsed && pop && (
        <div className="popover side-pop" style={{ top: Math.max(56, pop.top) }} role="menu" aria-label={pop.title} onMouseLeave={() => setPop(null)}>
          <div className="pop-title">{pop.title}</div>
          {pop.items.map(i => (
            <button key={i.id} role="menuitem" className={i.id === active ? "on" : ""} onClick={() => { onNavigate(i.id); setPop(null); }}>{i.label}</button>
          ))}
        </div>
      )}
    </nav>
  );
}
