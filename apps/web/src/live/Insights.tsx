/** Company comparison (catalogue M12.2) and capacity forecast (M11.3, M12.3). */
import { useEffect, useMemo, useState } from "react";
import { CrudPage } from "../crud/CrudPage";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

function useGet<T>(api: ApiClient, path: string | undefined) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  useEffect(() => {
    if (!path) { setState({ loading: false }); return; }
    let cancelled = false;
    setState(s => ({ ...s, loading: true }));
    api.get<T>(path).then(data => { if (!cancelled) setState({ data, loading: false }); }, (e: unknown) => { if (!cancelled) setState({ error: e instanceof Error ? e.message : "Could not load", loading: false }); });
    return () => { cancelled = true; };
  }, [api, path]);
  return state;
}
const fmt = (n: unknown) => Number(n ?? 0).toLocaleString("en-GB");
const horizon = (d: number | null | undefined) => (d === null || d === undefined ? "not growing" : d === 0 ? "already there" : d > 3650 ? "over 10 years" : d > 730 ? `${Math.round(d / 365)} years` : d > 90 ? `${Math.round(d / 30)} months` : `${d} days`);

interface ApiCompany { id: string; name: string; code: string | null; utilWarn: number; utilCrit: number; ipam: boolean; dhcp: boolean; dns: boolean; devices: boolean; sites: number; subnets: number;
  used: number | string; usable: number | string; subnetsFull: number; critical: number; warnings: number; openAlerts: number; deviceCount: number; devicesDown: number; leases: number;
  lastImport: string | null; daysToFull: number | null; growthPerDay: number | string | null }

const companyEntity: EntityDef = {
  id: "insights", singular: "company", plural: "companies", readOnly: true, readOnlyReason: "Computed from each company's data, limited to the modules you are granted.",
  fields: [
    { key: "name", label: "Company", type: "text", filter: "text" },
    { key: "sites", label: "Sites", type: "number", filter: "range" },
    { key: "subnets", label: "Subnets", type: "number", filter: "range" },
    { key: "pct", label: "IPv4 in use", type: "number", unit: "%", filter: "range" },
    { key: "subnetsFull", label: "Subnets full", type: "number", filter: "range" },
    { key: "full", label: "Full in", type: "text", filter: "text" },
    { key: "critical", label: "Critical findings", type: "number", filter: "range" },
    { key: "warnings", label: "Warnings", type: "number", filter: "range" },
    { key: "openAlerts", label: "Open alerts", type: "number", filter: "range" },
    { key: "devicesDown", label: "Devices down", type: "number", filter: "range" },
    { key: "leases", label: "Active leases", type: "number", filter: "range" },
    { key: "lastImport", label: "Last import (UTC)", type: "text", filter: "text" },
    { key: "access", label: "Your modules", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => String(r.name ?? ""),
  blank: () => ({})
};

export function Insights({ api, onRecordTitle, onDirtyChange }: { api: ApiClient; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }) {
  const { data, error, loading } = useGet<{ items: ApiCompany[] }>(api, "/insights");
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(c => ({
    id: c.id, name: c.name, sites: c.sites, subnets: c.subnets, pct: Number(c.usable) ? Math.round((100 * Number(c.used)) / Number(c.usable)) : undefined, subnetsFull: c.subnetsFull,
    full: c.ipam ? horizon(c.daysToFull) : undefined, critical: c.critical, warnings: c.warnings, openAlerts: c.openAlerts, devicesDown: c.devices ? c.devicesDown : undefined,
    leases: c.dhcp ? c.leases : undefined, lastImport: c.lastImport?.replace("T", " ").slice(0, 16),
    access: [c.ipam && "IPAM", c.dhcp && "DHCP", c.dns && "DNS", c.devices && "Devices"].filter(Boolean).join(", ") || "none"
  })), [data]);
  const total = (k: keyof ApiCompany) => (data?.items ?? []).reduce((n, c) => n + Number(c[k] ?? 0), 0);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      {data && (
        <div className="kpis">
          <div className="kpi"><span>{fmt(data.items.length)}</span>Companies</div>
          <div className="kpi"><span>{fmt(total("sites"))}</span>Sites</div>
          <div className="kpi"><span>{fmt(total("subnets"))}</span>Subnets</div>
          <div className="kpi sev-critical"><span>{fmt(total("critical"))}</span>Critical findings</div>
          <div className="kpi sev-warning"><span>{fmt(total("openAlerts"))}</span>Open alerts</div>
        </div>
      )}
      <CrudPage entity={companyEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Company comparison" loading={loading}
        description="Every company you can see side by side: size, address space in use, when it will be full at the current pace, findings, alerts and freshness. Empty cells are modules you are not granted for that company."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}

interface Fc { id: string; label: string | null; used: number; size: number; points: number; growthPerDay: number | null; daysToWarn: number | null; daysToFull: number | null }
const fcEntity: EntityDef = {
  id: "forecast", singular: "subnet", plural: "subnets", readOnly: true, readOnlyReason: "A straight-line trend of the daily utilisation history; plan with it, check it against known projects.",
  fields: [
    { key: "label", label: "Subnet", type: "text", mono: true, filter: "text" },
    { key: "pct", label: "In use now", type: "number", unit: "%", filter: "range" },
    { key: "growth", label: "Growth per month", type: "number", filter: "range" },
    { key: "warnIn", label: "Warning in", type: "text", filter: "text" },
    { key: "fullIn", label: "Full in", type: "text", filter: "text" },
    { key: "days", label: "Days to full", type: "number", filter: "range" },
    { key: "points", label: "History points", type: "number", inGrid: false }
  ],
  titleOf: r => String(r.label ?? ""),
  blank: () => ({})
};

export function Forecast({ api, customerId, customerName, onRecordTitle, onDirtyChange }: { api: ApiClient; customerId: string | undefined; customerName: string; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }) {
  const { data, error, loading } = useGet<{ thresholds: { warn: number; crit: number }; customer: Fc | null; sites: Fc[]; subnets: Fc[]; days: number }>(api, customerId ? `/customers/${customerId}/forecast` : undefined);
  const rows = useMemo<Row[]>(() => (data?.subnets ?? []).map(s => ({
    id: s.id, label: s.label ?? undefined, pct: s.size ? Math.round((100 * s.used) / s.size) : undefined, growth: s.growthPerDay === null ? undefined : Math.round(s.growthPerDay * 30 * 10) / 10,
    warnIn: horizon(s.daysToWarn), fullIn: horizon(s.daysToFull), days: s.daysToFull ?? undefined, points: s.points
  })), [data]);
  const c = data?.customer;
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      {data && (
        <section className="page">
          <div className="kpis">
            <div className="kpi"><span>{c && c.size ? `${Math.round((100 * c.used) / c.size)}%` : "–"}</span>{customerName}: IPv4 in use</div>
            <div className="kpi"><span>{c?.growthPerDay ? fmt(Math.round(c.growthPerDay * 30)) : "–"}</span>Addresses added per month</div>
            <div className="kpi sev-warning"><span>{horizon(c?.daysToWarn)}</span>Until the {data.thresholds.warn}% warning</div>
            <div className="kpi sev-critical"><span>{horizon(c?.daysToFull)}</span>Until {data.thresholds.crit}% (full)</div>
          </div>
          <h2>Sites that fill first</h2>
          <table className="dgrid compact-table">
            <thead><tr><th>Site</th><th>In use</th><th>Per month</th><th>Warning in</th><th>Full in</th></tr></thead>
            <tbody>{data.sites.slice(0, 10).map(s => <tr key={s.id}><td>{s.label}</td><td className="num">{s.size ? Math.round((100 * s.used) / s.size) : 0}%</td>
              <td className="num">{s.growthPerDay ? fmt(Math.round(s.growthPerDay * 30)) : 0}</td><td>{horizon(s.daysToWarn)}</td><td>{horizon(s.daysToFull)}</td></tr>)}
              {!data.sites.length && <tr><td colSpan={5} className="empty">Not enough history yet: the forecast needs at least two days of utilisation snapshots.</td></tr>}</tbody>
          </table>
        </section>
      )}
      <CrudPage entity={fcEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="Capacity forecast" loading={loading}
        description={`When each subnet reaches the warning and the full threshold at the pace of the last ${data?.days ?? 90} days (straight-line trend of the daily utilisation history). Sorted by the soonest to fill.`}
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}
