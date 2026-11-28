/**
 * Top bar (M01.1): app switcher (3x3 grid, top left), breadcrumbs, global search (Ctrl+K),
 * customer switcher, world clocks, notifications, light/dark toggle and the profile menu.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowLeft, Bell, ChevronDown, ChevronRight, CircleHelp, LayoutGrid, Moon, Search, Sun, UserCircle } from "lucide-react";
import { DEFAULT_PALETTE_ID, PALETTES } from "@synecc/ui";
import { locate, type ModuleContext } from "../engine/nav";
import { WorldClocks } from "../WorldClocks";
import { Icon } from "./common";

export type Role = "platform-admin" | "analyst";

function usePopover(): [boolean, (v: boolean) => void, RefObject<HTMLDivElement>] {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setOpen(false); } }; // an open record stays open
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return [open, setOpen, ref];
}

function Menu({ button, label, children, className = "" }: { button: (open: boolean, toggle: () => void) => ReactNode; label: string; children: (close: () => void) => ReactNode; className?: string }) {
  const [open, setOpen, ref] = usePopover();
  return (
    <div className={`menu-anchor ${className}`} ref={ref}>
      {button(open, () => setOpen(!open))}
      {open && <div className="popover" role="menu" aria-label={label}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

/**
 * Breadcrumbs (M01.1): every level is a link. The module opens a map of every module, group and screen; the group
 * lists its screens and the other groups of the module; the screen closes the open record and returns to the list.
 */
function Breadcrumbs({ contexts, active, record, onNavigate, onCloseRecord }: { contexts: readonly ModuleContext[]; active: string; record?: string; onNavigate(id: string): void; onCloseRecord(): void }) {
  const at = locate(contexts, active);
  if (!at) return <nav className="crumbs" aria-label="Breadcrumb" />;
  const item = (id: string, label: string, close: () => void) => (
    <button key={id} role="menuitem" className={id === active ? "on" : ""} aria-current={id === active ? "page" : undefined} onClick={() => { close(); onNavigate(id); }}>{label}</button>
  );
  return (
    <nav className="crumbs" aria-label="Breadcrumb" data-tour="breadcrumbs">
      <ol>
        <li>
          <Menu label="All modules" className="crumb-menu" button={(open, toggle) => (
            <button className="crumb" aria-haspopup="menu" aria-expanded={open} onClick={toggle} title="Every module and screen">{at.context.label}<ChevronDown size={12} aria-hidden="true" /></button>
          )}>
            {close => (
              <div className="crumb-map">
                {contexts.map(c => (
                  <section key={c.id} className={c.id === at.context.id ? "on" : ""}>
                    <h4><Icon name={c.icon} size={14} /> {c.label}</h4>
                    {c.groups.map(g => (
                      <div key={g.id} className="crumb-group">
                        <span>{g.label}</span>
                        {g.items.map(i => item(i.id, i.label, close))}
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          </Menu>
        </li>
        <li>
          <ChevronRight size={13} aria-hidden="true" />
          <Menu label={`${at.group.label} screens`} className="crumb-menu" button={(open, toggle) => (
            <button className="crumb" aria-haspopup="menu" aria-expanded={open} onClick={toggle}>{at.group.label}<ChevronDown size={12} aria-hidden="true" /></button>
          )}>
            {close => (
              <div className="crumb-list">
                {at.context.groups.map(g => (
                  <div key={g.id} className={`crumb-group ${g.id === at.group.id ? "on" : ""}`}>
                    <span>{g.label}</span>
                    {g.items.map(i => item(i.id, i.label, close))}
                  </div>
                ))}
              </div>
            )}
          </Menu>
        </li>
        <li aria-current={record ? undefined : "page"}>
          <ChevronRight size={13} aria-hidden="true" />
          {record ? <button className="crumb" onClick={onCloseRecord} title={`Back to the ${at.item.label} list`}>{at.item.label}</button> : <span className="crumb-here">{at.item.label}</span>}
        </li>
        {record && <li aria-current="page"><ChevronRight size={13} aria-hidden="true" /><span className="crumb-here">{record}</span></li>}
      </ol>
    </nav>
  );
}

const NOTIFICATIONS = [
  { id: "n1", tone: "crit", text: "Conflict: 10.20.4.0/24 is defined in Infoblox and Microsoft IPAM", when: "12 min ago" },
  { id: "n2", tone: "warn", text: "Licence for 3 firewalls expires in 21 days", when: "2 h ago" },
  { id: "n3", tone: "info", text: "Nightly import from Infoblox Universal DDI finished", when: "06:00" }
];

interface Props {
  contexts: readonly ModuleContext[];
  context: ModuleContext;
  onSwitchContext(id: string): void;
  /** Screen shown now and the open record (drawer), for the breadcrumb trail. */
  active: string;
  record?: string;
  onNavigate(id: string): void;
  /** Close the open record and go back to its list. */
  onCloseRecord(): void;
  /** Previous screen (Alt+Left), when there is one. */
  back?: { label: string; go(): void };
  onOpenPalette(): void;
  customers: readonly string[];
  customer: string;
  setCustomer(c: string): void;
  palette: string;
  setPalette(p: string): void;
  role: Role;
  setRole(r: Role): void;
  /** Animated background behind the interface: off, subtle or medium (per browser). */
  background: string;
  setBackground(b: string): void;
  /** Assistant suggestions on or off (per browser). */
  assistant: string;
  setAssistant(a: string): void;
  /** Signed-in person; undefined in demo mode. */
  user?: { name: string; email: string; grants: number };
  onSignOut?(): void;
  onHelp(): void;
  /** Open alerts of the selected company (live mode); undefined shows the demo notifications. */
  alerts?: { title: string; severity: string; when: string }[];
  onOpenAlerts?(): void;
}

export function TopBar({ contexts, context, onSwitchContext, active, record, onNavigate, onCloseRecord, back, onOpenPalette, customers, customer, setCustomer, palette, setPalette, role, setRole, background, setBackground, assistant, setAssistant, user, onSignOut, onHelp, alerts, onOpenAlerts }: Props) {
  const notes = alerts ? alerts.slice(0, 6).map((a, i) => ({ id: `a${i}`, tone: a.severity === "critical" ? "crit" : a.severity === "warning" ? "warn" : "info", text: a.title, when: a.when })) : NOTIFICATIONS;
  const count = alerts ? alerts.length : NOTIFICATIONS.length;
  const mode = PALETTES.find(p => p.id === palette)?.mode ?? "dark";
  const toggleTheme = () => setPalette(mode === "dark" ? "systal-light" : DEFAULT_PALETTE_ID);

  return (
    <header className="topbar">
      <Menu label="Modules" className="switcher" button={(open, toggle) => (
        <button className="app-switch" aria-haspopup="menu" aria-expanded={open} onClick={toggle} title="Switch module" data-tour="module-switcher">
          <LayoutGrid size={18} />
          <span className="brand">Sy<b>NECC</b></span>
          <span className="ctx-name"><Icon name={context.icon} size={15} /> {context.label}</span>
        </button>
      )}>
        {close => (
          <div className="app-grid">
            {contexts.map(c => (
              <button key={c.id} role="menuitem" className={c.id === context.id ? "on" : ""} onClick={() => { onSwitchContext(c.id); close(); }}>
                <Icon name={c.icon} size={22} />
                <strong>{c.label}</strong>
                <span>{c.description}</span>
              </button>
            ))}
          </div>
        )}
      </Menu>

      {back && (
        <button className="icon-btn back" data-tour="back" onClick={back.go} title={`Back to ${back.label} (Alt+Left)`} aria-label={`Back to ${back.label}`}><ArrowLeft size={17} /></button>
      )}
      <Breadcrumbs contexts={contexts} active={active} record={record} onNavigate={onNavigate} onCloseRecord={onCloseRecord} />

      <span className="grow" />

      <button className="global-search" onClick={onOpenPalette} aria-label="Search everything (Ctrl+K)" data-tour="search">
        <Search size={15} aria-hidden="true" /><span>Search or jump to…</span><kbd>Ctrl K</kbd>
      </button>

      <label className="ctx" data-tour="company">
        <span className="sr-only">Customer</span>
        <select aria-label="Customer" value={customer} onChange={e => setCustomer(e.target.value)}>
          {customers.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>

      <div className="clock-slot"><WorldClocks /></div>

      <Menu label="Notifications" button={(open, toggle) => (
        <button className="icon-btn badge-host" data-tour="notifications" aria-haspopup="menu" aria-expanded={open} onClick={toggle} aria-label={`Notifications, ${count} open`}>
          <Bell size={18} />{count > 0 && <span className="dot">{count > 99 ? "99+" : count}</span>}
        </button>
      )}>
        {() => (
          <div className="notes">
            <div className="pop-title">Notifications</div>
            {notes.length === 0 && <p className="muted small">No open alerts for this company.</p>}
            {notes.map(n => (
              <div key={n.id} className={`note ${n.tone}`}><span>{n.text}</span><em>{n.when}</em></div>
            ))}
            {onOpenAlerts && <button className="btn neutral sm" onClick={onOpenAlerts}>Open alert inbox ({count})</button>}
          </div>
        )}
      </Menu>

      <button className="icon-btn" onClick={onHelp} aria-label="Help for this screen (F1)" title="Help (F1)" data-tour="help"><CircleHelp size={18} /></button>

      <button className="icon-btn" onClick={toggleTheme} aria-label={mode === "dark" ? "Switch to light theme" : "Switch to dark theme"} title="Light / dark">
        {mode === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <Menu label="Profile" button={(open, toggle) => (
        <button className="icon-btn" aria-haspopup="menu" aria-expanded={open} onClick={toggle} aria-label="Profile and settings" data-tour="profile"><UserCircle size={20} /></button>
      )}>
        {() => (
          <div className="profile">
            <div className="who">
              <strong>{user?.name ?? "Demo user"}</strong>
              <span className="muted">{user?.email ?? "Synthetic demo data, no sign-in"}</span>
            </div>
            <label>Palette
              <select value={palette} onChange={e => setPalette(e.target.value)}>
                {PALETTES.map(p => <option key={p.id} value={p.id}>{p.name}{p.id === DEFAULT_PALETTE_ID ? " (default)" : ""}</option>)}
              </select>
            </label>
            <label className="bg-choice">Assistant suggestions
              <select value={assistant} onChange={e => setAssistant(e.target.value)}>
                <option value="on">On: suggest walk-throughs when something seems hard</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label className="bg-choice">Animated background
              <select value={background} onChange={e => setBackground(e.target.value)}>
                <option value="off">Off</option>
                <option value="subtle">Subtle</option>
                <option value="medium">Medium</option>
              </select>
            </label>
            {user ? (
              <p className="small muted">Role: {role === "platform-admin" ? "platform administrator" : "member"} · {user.grants} active grant{user.grants === 1 ? "" : "s"}</p>
            ) : (
              <label>Role (demo)
                <select value={role} onChange={e => setRole(e.target.value as Role)}>
                  <option value="platform-admin">Platform administrator: can edit governance</option>
                  <option value="analyst">Analyst: view only</option>
                </select>
              </label>
            )}
            <div className="perm">
              <div className="pop-title">Your permissions</div>
              <ul>
                <li>{role === "platform-admin" ? "Add, edit and delete customers, teams, people and grants" : "View customers, teams, people and grants"}</li>
                <li>View DNS, DHCP and IPAM for the customers you are granted</li>
                <li>Platform data is read-only in v1</li>
              </ul>
            </div>
            {onSignOut ? <button className="btn neutral sm" onClick={onSignOut}>Sign out</button> : <span className="small muted">Demo mode: nothing is saved.</span>}
          </div>
        )}
      </Menu>
    </header>
  );
}
