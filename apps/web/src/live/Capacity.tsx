/**
 * Capacity and data volume (catalogue M24.2 and M24.1): consolidated managed data per company for network engineers,
 * and every database table with its object and record count for administrators. Counts only, never record values.
 */
import { useEffect, useMemo, useState } from "react";
import catalog from "../../../../docs/catalog/synecc-catalog.json";
import { CrudPage } from "../crud/CrudPage";
import type { EntityDef, FieldDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

interface Company { id: string; code: string | null; name: string; status: string; metrics: Record<string, number | string | undefined> }
interface TableRow { table: string; rows: number; bytes: number; indexBytes: number }
interface CapacityResponse { generatedAt: string; admin: boolean; companies: Company[]; tables: TableRow[] }

const METRICS: readonly [string, string][] = [
  ["subnets_v4", "IPv4 subnets"], ["subnets_v6", "IPv6 subnets"], ["containers", "Containers"], ["addresses", "IP addresses"],
  ["reservations", "Reservations"], ["fixed_addresses", "Fixed / host"], ["distinct_macs", "MAC addresses"], ["dhcp_ranges", "DHCP ranges"],
  ["dhcp_exclusions", "DHCP exclusions"], ["dns_records", "DNS records"], ["dns_a", "A"], ["dns_aaaa", "AAAA"], ["dns_ptr", "PTR"],
  ["dns_cname", "CNAME"], ["dns_other", "Other DNS"], ["zones", "Zones"], ["reverse_zones", "Reverse zones"], ["sources", "Sources"],
  ["import_runs", "Import runs"], ["people", "Customer staff"], ["grants_active", "Active grants"], ["grants_expired", "Expired grants"]
];
const NOT_GRANTED = "—";
const fmt = (n: number) => n.toLocaleString("en-GB");
const mb = (b: number) => `${(b / 1048576).toLocaleString("en-GB", { maximumFractionDigits: 1 })} MB`;

const companyEntity: EntityDef = {
  id: "capacity", singular: "company", plural: "companies", readOnly: true,
  readOnlyReason: "Counts of managed objects, refreshed every time you open this screen. A dash means you have no grant for that module.",
  fields: [
    { key: "name", label: "Company", type: "text", filter: "text" },
    { key: "code", label: "Code", type: "text", mono: true, filter: "text" },
    { key: "total", label: "Managed objects", type: "number", filter: "range" },
    ...METRICS.map(([key, label]): FieldDef => ({ key, label, type: "number", filter: "range" })),
    { key: "lastImport", label: "Last import (UTC)", type: "text", mono: true, filter: "text" }
  ],
  titleOf: r => String(r.name ?? ""),
  blank: () => ({})
};

const MODULE_NAME = new Map(catalog.modules.map(m => [m.id, m.name]));
const TABLE_DOC = new Map((catalog as { tables?: { table: string; module: string; object: string; description: string }[] }).tables?.map(t => [t.table, t]) ?? []);

const tableEntity: EntityDef = {
  id: "tables", singular: "table", plural: "tables", readOnly: true,
  readOnlyReason: "Database tables with exact record counts and sizes (administrators only).",
  fields: [
    { key: "table", label: "Table", type: "text", mono: true, filter: "text" },
    { key: "module", label: "Module", type: "text", filter: "text" },
    { key: "object", label: "Object", type: "text", filter: "text" },
    { key: "rows", label: "Records", type: "number", filter: "range" },
    { key: "sizeMb", label: "Size (MB)", type: "number", filter: "range" },
    { key: "indexMb", label: "Indexes (MB)", type: "number", filter: "range" },
    { key: "description", label: "What it stores", type: "textarea", inGrid: false }
  ],
  titleOf: r => String(r.table ?? ""),
  blank: () => ({})
};

const OBJECT_KEYS = ["subnets_v4", "subnets_v6", "containers", "addresses", "dhcp_ranges", "dhcp_exclusions", "dns_records", "zones"];

export function Capacity({ api, onRecordTitle, onDirtyChange }: { api: ApiClient; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }) {
  const [data, setData] = useState<CapacityResponse | undefined>();
  const [error, setError] = useState<string | undefined>();
  useEffect(() => { api.get<CapacityResponse>("/admin/capacity").then(setData, (e: unknown) => setError(e instanceof Error ? e.message : "Could not load")); }, [api]);

  const companies = useMemo<Row[]>(() => (data?.companies ?? []).map(c => {
    const row: Row = { id: c.id, name: c.name, code: c.code ?? undefined };
    let total = 0;
    for (const [k] of METRICS) {
      const v = c.metrics[k];
      row[k] = typeof v === "number" ? v : undefined;
      if (typeof v === "number" && OBJECT_KEYS.includes(k)) total += v;
    }
    row.total = total;
    row.lastImport = typeof c.metrics.last_import === "string" ? c.metrics.last_import.replace("T", " ").slice(0, 16) : undefined;
    return row;
  }), [data]);
  const tables = useMemo<Row[]>(() => (data?.tables ?? []).map(t => {
    const doc = TABLE_DOC.get(t.table);
    return { id: t.table, table: t.table, module: doc ? `${doc.module} ${MODULE_NAME.get(doc.module) ?? ""}` : "Undocumented", object: doc?.object ?? "?",
      rows: t.rows, sizeMb: Math.round(t.bytes / 104857.6) / 10, indexMb: Math.round(t.indexBytes / 104857.6) / 10, description: doc?.description };
  }), [data]);

  if (error) return <section className="page"><h1>Capacity and data volume</h1><p className="ferr">{error}</p></section>;
  if (!data) return <section className="page"><h1>Capacity and data volume</h1><p className="muted">Counting managed data…</p></section>;
  const sum = (k: string) => companies.reduce((n, r) => n + (typeof r[k] === "number" ? Number(r[k]) : 0), 0);
  const totalRows = data.tables.reduce((n, t) => n + t.rows, 0);
  const totalBytes = data.tables.reduce((n, t) => n + t.bytes, 0);

  return (
    <>
      <div className="kpis">
        <div className="kpi"><span>{fmt(companies.length)}</span>Companies</div>
        <div className="kpi"><span>{fmt(sum("subnets_v4") + sum("subnets_v6"))}</span>Subnets</div>
        <div className="kpi"><span>{fmt(sum("addresses"))}</span>IP addresses</div>
        <div className="kpi"><span>{fmt(sum("dns_records"))}</span>DNS records</div>
        <div className="kpi"><span>{fmt(sum("dhcp_ranges"))}</span>DHCP ranges</div>
        <div className="kpi"><span>{fmt(sum("total"))}</span>Managed objects</div>
        {data.admin && <div className="kpi"><span>{fmt(totalRows)}</span>Database records ({mb(totalBytes)})</div>}
      </div>
      <CrudPage entity={companyEntity} rows={companies} setRows={() => undefined} roleCanEdit={false}
        title="Capacity and data volume" description={`Managed data per company (counts only; ${NOT_GRANTED} means no grant for that module). Generated ${data.generatedAt.replace("T", " ").slice(0, 16)} UTC. Export gives a CSV for reports.`}
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
      {data.admin && (
        <div className="section-gap">
          <CrudPage entity={tableEntity} rows={tables} setRows={() => undefined} roleCanEdit={false}
            title="Tables and record counts" description="Every table in the SyNECC database, the module and object it stores, exact record count and size."
            onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
        </div>
      )}
    </>
  );
}
