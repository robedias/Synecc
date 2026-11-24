import { useEffect, useState } from "react";

/** M02.5 world clocks: the user's zone first, then any extra zones they add. Stored per browser until the profile API exists. */
const ALL_ZONES: string[] = (() => {
  try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); }
  catch { return ["UTC", "Europe/London", "America/New_York", "America/Sao_Paulo", "Asia/Singapore"]; }
})();

function load(): string[] {
  try { const v = JSON.parse(localStorage.getItem("synecc.clocks") ?? "[]"); return Array.isArray(v) ? v.filter((z): z is string => typeof z === "string") : []; }
  catch { return []; }
}

const fmt = (zone: string, now: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(now);
const short = (zone: string) => zone.split("/").pop()?.replace(/_/g, " ") ?? zone;

export function WorldClocks() {
  const home = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [zones, setZones] = useState<string[]>(load);
  const [now, setNow] = useState(() => new Date());
  const [open, setOpen] = useState(false);

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { try { localStorage.setItem("synecc.clocks", JSON.stringify(zones)); } catch { /* ignore */ } }, [zones]);

  return (
    <div className="clocks">
      <button className="clock home" onClick={() => setOpen(o => !o)} aria-expanded={open} title={`Your time zone: ${home}. Click to add clocks.`}>
        {fmt(home, now)} <span>{short(home)}</span>
      </button>
      {zones.map(z => (
        <span key={z} className="clock">{fmt(z, now)} <span>{short(z)}</span>
          <button aria-label={`Remove ${z}`} onClick={() => setZones(zones.filter(x => x !== z))}>×</button>
        </span>
      ))}
      {open && (
        <select aria-label="Add a time zone" value="" onChange={e => { if (e.target.value && !zones.includes(e.target.value)) setZones([...zones, e.target.value]); setOpen(false); }}>
          <option value="">Add a clock…</option>
          {ALL_ZONES.map(z => <option key={z} value={z}>{z}</option>)}
        </select>
      )}
    </div>
  );
}
