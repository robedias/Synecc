/**
 * Top bar (M01.1): app switcher (3x3 grid, top left), breadcrumbs, global search (Ctrl+K),
 * customer switcher, world clocks, notifications, light/dark toggle and the profile menu.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Bell, ChevronRight, CircleHelp, LayoutGrid, Moon, Search, Sun, UserCircle } from "lucide-react";
import { DEFAULT_PALETTE_ID, PALETTES } from "@synecc/ui";
import type { ModuleContext } from "../engine/nav";
import { WorldClocks } from "../WorldClocks";
import { Icon } from "./common";

export type Role = "platform-admin" | "analyst";

function usePopover(): [boolean, (v: boolean) => void, RefObject<HTMLDivElement>] {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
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

const NOTIFICATIONS = [
  { id: "n1", tone: "crit", text: "Conflict: 10.20.4.0/24 is defined in Infoblox and Microsoft IPAM", when: "12 min ago" },
  { id: "n2", tone: "warn", text: "Licence for 3 firewalls expires in 21 days", when: "2 h ago" },
  { id: "n3", tone: "info", text: "Nightly import from Infoblox Universal DDI finished", when: "06:00" }
];

interface Props {
  contexts: readonly ModuleContext[];
  context: ModuleContext;
  onSwitchContext(id: string): void;
  trail: readonly string[];
  onOpenPalette(): void;
  customers: readonly string[];
  customer: string;
  setCustomer(c: string): void;
  palette: string;
  setPalette(p: string): void;
  role: Role;
  setRole(r: Role): void;
  /** Signed-in person; undefined in demo mode. */
  user?: { name: string; email: string; grants: number };
  onSignOut?(): void;
  onHelp(): void;
  /** Open alerts of the selected company (live mode); undefined shows the demo notifications. */
  alerts?: { title: string; severity: string; when: string }[];
  onOpenAlerts?(): void;
}

export function TopBar({ contexts, context, onSwitchContext, trail, onOpenPalette, customers, customer, setCustomer, palette, setPalette, role, setRole, user, onSignOut, onHelp, alerts, onOpenAlerts }: Props) {
  const notes = alerts ? alerts.slice(0, 6).map((a, i) => ({ id: `a${i}`, tone: a.severity === "critical" ? "crit" : a.severity === "warning" ? "warn" : "info", text: a.title, when: a.when })) : NOTIFICATIONS;
  const count = alerts ? alerts.length : NOTIFICATIONS.length;
  const mode = PALETTES.find(p => p.id === palette)?.mode ?? "dark";
  const toggleTheme = () => setPalette(mode === "dark" ? "systal-light" : DEFAULT_PALETTE_ID);

  return (
    <header className="topbar">
      <Menu label="Modules" className="switcher" button={(open, toggle) => (
        <button className="app-switch" aria-haspopup="menu" aria-expanded={open} onClick={toggle} title="Switch module">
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

      <nav className="crumbs" aria-label="Breadcrumb">
        <ol>
          {trail.map((t, i) => (
            <li key={`${i}-${t}`} aria-current={i === trail.length - 1 ? "page" : undefined}>
              {i > 0 && <ChevronRight size={13} aria-hidden="true" />}{t}
            </li>
          ))}
        </ol>
      </nav>

      <span className="grow" />

      <button className="global-search" onClick={onOpenPalette} aria-label="Search everything (Ctrl+K)">
        <Search size={15} aria-hidden="true" /><span>Search or jump to…</span><kbd>Ctrl K</kbd>
      </button>

      <label className="ctx">
        <span className="sr-only">Customer</span>
        <select aria-label="Customer" value={customer} onChange={e => setCustomer(e.target.value)}>
          {customers.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>

      <div className="clock-slot"><WorldClocks /></div>

      <Menu label="Notifications" button={(open, toggle) => (
        <button className="icon-btn badge-host" aria-haspopup="menu" aria-expanded={open} onClick={toggle} aria-label={`Notifications, ${count} open`}>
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

      <button className="icon-btn" onClick={onHelp} aria-label="Help for this screen (F1)" title="Help (F1)"><CircleHelp size={18} /></button>

      <button className="icon-btn" onClick={toggleTheme} aria-label={mode === "dark" ? "Switch to light theme" : "Switch to dark theme"} title="Light / dark">
        {mode === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button>

      <Menu label="Profile" button={(open, toggle) => (
        <button className="icon-btn" aria-haspopup="menu" aria-expanded={open} onClick={toggle} aria-label="Profile and settings"><UserCircle size={20} /></button>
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
