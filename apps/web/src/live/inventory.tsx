/**
 * Live inventory screens (M05.2, M07.1) and the subnet Endpoints section (M05.7, Roberto's correlation request):
 * every address in a subnet with its DNS names, MACs, sources and consistency findings.
 */
import { useCallback, useEffect, useState } from "react";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";
import { FINDING_LABELS as FINDING_LABEL_LONG } from "./screens";

interface ApiSubnet { id: string; network: string; kind: string; name: string | null; view: string; vlan: string | null; comment: string | null; source: string; attributes: Record<string, string>;
  location: Record<string, string>; siteName: string | null;
  used: number | null; usable: number | string | null; findings: number; codes: string[] | null; worst: number | null }
interface ApiZone { id: string; fqdn: string; kind: string; view: string; signed: boolean | null; source: string; records: number }
interface Finding { code: string; severity: "info" | "warning"; message: string }
interface Endpoint { ip: string; names: string[]; macs: string[]; sources: string[]; findings: Finding[]; cmdb: { name: string; ciClass?: string }[] }
interface EndpointsResponse { subnet: { id: string; network: string }; access: { ipam: boolean; dns: boolean }; endpoints: Endpoint[]; truncated: boolean }

const READ_ONLY = "Imported from the customer's platforms. SyNECC v1 never writes back.";

export const liveSubnetEntity: EntityDef = {
  id: "subnets", singular: "subnet", plural: "subnets", readOnly: true, readOnlyReason: READ_ONLY,
  fields: [
    { key: "network", label: "Network", type: "cidr", mono: true, filter: "text" },
    { key: "name", label: "Name", type: "text", filter: "text" },
    { key: "kind", label: "Kind", type: "select", options: ["Network", "Container"], filter: "select" },
    { key: "vlan", label: "VLAN", type: "text", filter: "text" },
    { key: "utilisation", label: "Utilisation", type: "number", unit: "%", filter: "range" },
    { key: "used", label: "In use", type: "number", filter: "range" },
    { key: "health", label: "Health", type: "select", options: ["Critical", "Warning", "Info", "OK"], filter: "select" },
    { key: "issues", label: "Findings", type: "text", filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "location", label: "Location", type: "text", filter: "text", inGrid: false },
    { key: "building", label: "Building", type: "text", filter: "text", inGrid: false },
    { key: "comment", label: "Comment", type: "text", filter: "text", inGrid: false },
    { key: "view", label: "View", type: "text", filter: "text", inGrid: false },
    { key: "source", label: "Source", type: "text", filter: "text" }
  ],
  titleOf: r => `${String(r.network ?? "")} ${String(r.name ?? "")}`.trim(),
  blank: () => ({})
};

export const liveZoneEntity: EntityDef = {
  id: "zones", singular: "DNS zone", plural: "DNS zones", readOnly: true, readOnlyReason: READ_ONLY,
  fields: [
    { key: "zone", label: "Zone", type: "text", mono: true, filter: "text" },
    { key: "type", label: "Type", type: "select", options: ["Authoritative", "Reverse", "Forward", "Delegated", "Conditional-forwarder", "Stub"], filter: "select" },
    { key: "records", label: "Records", type: "number", filter: "range" },
    { key: "dnssec", label: "DNSSEC", type: "select", options: ["Signed", "Unsigned", "Unknown"], filter: "select" },
    { key: "view", label: "View", type: "text", filter: "text" },
    { key: "source", label: "Source", type: "text", filter: "text" }
  ],
  titleOf: r => String(r.zone ?? ""),
  blank: () => ({})
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function useInventory(api: ApiClient | undefined, customerId: string | undefined, screen: string) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    if (!api || !customerId || (screen !== "subnets" && screen !== "zones")) return;
    setLoading(true);
    try {
      if (screen === "subnets") {
        const r = await api.get<{ items: ApiSubnet[] }>(`/customers/${customerId}/subnets`);
        setRows(r.items.map(s => {
          const usable = s.usable == null ? undefined : Number(s.usable);
          return {
            id: s.id, network: s.network, name: s.name ?? undefined, kind: cap(s.kind), vlan: s.vlan ?? undefined,
            utilisation: s.used != null && usable ? Math.min(100, Math.round((100 * s.used) / usable)) : undefined, used: s.used ?? undefined,
            health: s.worst === 1 ? "Critical" : s.worst === 2 ? "Warning" : s.worst === 3 ? "Info" : "OK",
            issues: (s.codes ?? []).map(code => FINDING_LABEL_LONG[code] ?? code).join("; ") || undefined,
            site: s.siteName ?? undefined, location: [s.location.region, s.location.country, s.location.state, s.location.city].filter(Boolean).join(" › ") || undefined,
            building: s.location.building, comment: s.comment ?? undefined, view: s.view || undefined, source: s.source,
            attrs: JSON.stringify(s.attributes ?? {}), loc: JSON.stringify(s.location ?? {})
          };
        }));
      } else {
        const r = await api.get<{ items: ApiZone[] }>(`/customers/${customerId}/zones`);
        setRows(r.items.map(z => ({ id: z.id, zone: z.fqdn, type: cap(z.kind), records: z.records, dnssec: z.signed === null ? "Unknown" : z.signed ? "Signed" : "Unsigned", view: z.view || undefined, source: z.source })));
      }
      setError(undefined);
    } catch (e) {
      setRows([]);
      setError(e instanceof Error ? e.message : "Could not load");
    } finally {
      setLoading(false);
    }
  }, [api, customerId, screen]);

  useEffect(() => { void load(); }, [load]);
  return { rows, loading, error };
}

const FINDING_LABEL: Record<string, string> = {
  A_WITHOUT_PTR: "No PTR", PTR_WITHOUT_A: "PTR without A", FORWARD_REVERSE_MISMATCH: "A/PTR mismatch",
  OUTSIDE_SUBNETS: "Outside subnets", NOT_IN_IPAM: "Not in IPAM", CMDB_NAME_MISMATCH: "CMDB name differs"
};

/** Endpoints tab of the subnet drawer. */
export function SubnetEndpoints({ api, customerId, subnetId }: { api: ApiClient; customerId: string; subnetId: string }) {
  const [data, setData] = useState<EndpointsResponse | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [onlyIssues, setOnlyIssues] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setData(undefined);
    api.get<EndpointsResponse>(`/customers/${customerId}/subnets/${subnetId}/endpoints`)
      .then(d => { if (!cancelled) setData(d); }, (e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : "Could not load endpoints"); });
    return () => { cancelled = true; };
  }, [api, customerId, subnetId]);

  if (error) return <p className="ferr">{error}</p>;
  if (!data) return <p className="muted small">Correlating endpoints…</p>;
  const withIssues = data.endpoints.filter(e => e.findings.length);
  const list = onlyIssues ? withIssues : data.endpoints;
  return (
    <section className="endpoints">
      <header>
        <h3>Endpoints <span className="muted">({data.endpoints.length}, {withIssues.length} with findings)</span></h3>
        <label className="small"><input type="checkbox" checked={onlyIssues} onChange={e => setOnlyIssues(e.target.checked)} /> Only with findings</label>
      </header>
      {!data.access.dns && <p className="notice">You have no DNS access for this customer, so DNS names and DNS checks are not shown.</p>}
      {data.truncated && <p className="notice">Showing the first 20 000 addresses only.</p>}
      <div className="ep-scroll">
        <table className="dgrid ep">
          <thead><tr><th>Address</th><th>Names</th><th>MAC</th><th>CMDB</th><th>Sources</th><th>Findings</th></tr></thead>
          <tbody>
            {list.map(e => (
              <tr key={e.ip}>
                <td className="mono">{e.ip}</td>
                <td>{e.names.join(", ")}</td>
                <td className="mono">{e.macs.join(", ")}</td>
                <td>{(e.cmdb ?? []).map(c => c.name).join(", ")}</td>
                <td className="small muted">{e.sources.map(s => s.split(":")[0]).filter((v, i, a) => a.indexOf(v) === i).join(", ")}</td>
                <td>{e.findings.map(f => <span key={f.code} className={`pill ${f.severity === "warning" ? "warn" : "info"}`} title={f.message}>{FINDING_LABEL[f.code] ?? f.code}</span>)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={6} className="empty">No endpoints{onlyIssues ? " with findings" : ""} in this subnet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
