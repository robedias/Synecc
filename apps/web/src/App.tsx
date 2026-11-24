import { useEffect, useMemo, useState } from "react";
import { DEFAULT_PALETTE_ID, PALETTES } from "@synecc/ui";
import { SubnetPlanner } from "./SubnetPlanner";
import { WorldClocks } from "./WorldClocks";

const MODULES = [
  { id: "overview", label: "Overview", ready: false },
  { id: "ipam", label: "IPAM", ready: false },
  { id: "dhcp", label: "DHCP", ready: false },
  { id: "dns", label: "DNS", ready: false },
  { id: "devices", label: "Devices", ready: false },
  { id: "planner", label: "Subnet planner", ready: true },
  { id: "audit", label: "Audit", ready: false },
  { id: "governance", label: "Governance", ready: false }
] as const;

type ModuleId = (typeof MODULES)[number]["id"];

function readStored(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export function App() {
  const [palette, setPalette] = useState(() => readStored("synecc.palette", DEFAULT_PALETTE_ID));
  const [active, setActive] = useState<ModuleId>("planner");

  useEffect(() => {
    if (palette === DEFAULT_PALETTE_ID) document.documentElement.removeAttribute("data-palette");
    else document.documentElement.setAttribute("data-palette", palette);
    try { localStorage.setItem("synecc.palette", palette); } catch { /* storage unavailable: keep the choice for this session */ }
  }, [palette]);

  const current = useMemo(() => MODULES.find(m => m.id === active), [active]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">Sy<b>NECC</b></div>
        <label className="ctx">Customer
          <select aria-label="Customer" defaultValue="example"><option value="example">Example Customer</option></select>
        </label>
        <span className="badge" title="Platforms feeding this customer">Infoblox · Microsoft</span>
        <span className="grow" />
        <WorldClocks />
        <label className="ctx" htmlFor="palette">Palette</label>
        <select id="palette" value={palette} onChange={e => setPalette(e.target.value)}>
          {PALETTES.map(p => <option key={p.id} value={p.id}>{p.name}{p.id === DEFAULT_PALETTE_ID ? " (default)" : ""}</option>)}
        </select>
      </header>
      <nav className="rail" aria-label="Modules">
        {MODULES.map(m => (
          <button key={m.id} className={m.id === active ? "on" : ""} onClick={() => setActive(m.id)} aria-current={m.id === active ? "page" : undefined}>
            {m.label}{!m.ready && <span className="soon">soon</span>}
          </button>
        ))}
      </nav>
      <main className="main">
        {active === "planner" ? <SubnetPlanner /> : (
          <section className="placeholder">
            <h1>{current?.label}</h1>
            <p>This module is planned in the build catalogue and arrives in a later phase. Phase P0 delivers the shell, palettes, world clocks and the subnet planner engine.</p>
          </section>
        )}
      </main>
    </div>
  );
}
