/** VLAN and IPv6 views (catalogue M05.6): VLANs per site with dual-stack status, and the IPv6 prefix hierarchy. */
import { useEffect, useMemo, useState } from "react";
import { CrudPage } from "../crud/CrudPage";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

interface Common { api: ApiClient; customerId: string | undefined; onRecordTitle(t: string | undefined): void; onDirtyChange(d: boolean): void }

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

interface ApiVlan { id: string; vlanId: string; name: string | null; site: string | null; subnets: number; interfaces: number; devices: number; v4: number; v6: number; networks: string | null }
const vlanEntity: EntityDef = {
  id: "vlans", singular: "VLAN", plural: "VLANs", readOnly: true, readOnlyReason: "Built by SyNECC from the subnets and device interfaces of every platform.",
  fields: [
    { key: "vlanId", label: "VLAN", type: "text", mono: true, filter: "text" },
    { key: "name", label: "Name", type: "text", filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "networks", label: "Networks", type: "text", mono: true, filter: "text" },
    { key: "stack", label: "IP versions", type: "select", options: ["IPv4 only", "IPv6 only", "Dual stack", "No subnet"], filter: "select" },
    { key: "interfaces", label: "Interfaces", type: "number", filter: "range" },
    { key: "devices", label: "Devices", type: "number", filter: "range" }
  ],
  titleOf: r => `VLAN ${String(r.vlanId ?? "")} ${String(r.site ?? "")}`.trim(),
  blank: () => ({})
};

function VlanMembers({ api, customerId, vlanId }: { api: ApiClient; customerId: string; vlanId: string }) {
  const { data, error } = useGet<{ subnets: { id: string; network: string; name: string | null; used: number | null; source: string }[]; interfaces: { id: string; device: string; name: string; status: string; ip: string | null; description: string | null }[] }>(api, `/customers/${customerId}/vlans/${vlanId}`);
  if (error) return <p className="ferr">{error}</p>;
  if (!data) return <p className="muted small">Loading…</p>;
  return (
    <section className="endpoints">
      <header><h3>Subnets <span className="muted">({data.subnets.length})</span></h3></header>
      <div className="ep-scroll"><table className="dgrid ep"><thead><tr><th>Network</th><th>Name</th><th>In use</th><th>Platform</th></tr></thead>
        <tbody>{data.subnets.map(s => <tr key={s.id}><td className="mono">{s.network}</td><td>{s.name}</td><td>{s.used}</td><td>{s.source}</td></tr>)}
          {!data.subnets.length && <tr><td colSpan={4} className="empty">No subnet uses this VLAN at this site: only device ports carry it.</td></tr>}</tbody></table></div>
      <header><h3>Interfaces <span className="muted">({data.interfaces.length})</span></h3></header>
      <div className="ep-scroll"><table className="dgrid ep"><thead><tr><th>Device</th><th>Interface</th><th>Status</th><th>IP</th><th>Description</th></tr></thead>
        <tbody>{data.interfaces.map(i => <tr key={i.id}><td className="mono">{i.device}</td><td className="mono">{i.name}</td><td>{i.status}</td><td className="mono">{i.ip}</td><td>{i.description}</td></tr>)}
          {!data.interfaces.length && <tr><td colSpan={5} className="empty">No device interface in this VLAN (or no Devices access).</td></tr>}</tbody></table></div>
    </section>
  );
}

export function Vlans({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useGet<{ items: ApiVlan[] }>(api, customerId ? `/customers/${customerId}/vlans` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(v => ({
    id: v.id, vlanId: v.vlanId, name: v.name ?? undefined, site: v.site ?? "(no site)", networks: v.networks ?? undefined,
    stack: v.v4 && v.v6 ? "Dual stack" : v.v6 ? "IPv6 only" : v.v4 ? "IPv4 only" : "No subnet", interfaces: v.interfaces, devices: v.devices
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={vlanEntity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="VLANs" loading={loading}
        description="Every VLAN per site, from subnet VLAN numbers and device interfaces: its networks, whether it is IPv4, IPv6 or dual stack, and the ports that carry it. A VLAN with ports but no subnet is worth a look."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange}
        extra={customerId ? row => <VlanMembers api={api} customerId={customerId} vlanId={row.id} /> : undefined} />
    </>
  );
}

interface ApiV6 { id: string; network: string; length: number; kind: string; name: string | null; vlan: string | null; site: string | null; source: string; parent: string | null; depth: number; addresses: number; aaaa: number; ipv4Pair: string | null }
const v6Entity: EntityDef = {
  id: "ipv6", singular: "IPv6 prefix", plural: "IPv6 prefixes", readOnly: true, readOnlyReason: "Imported from the customer's platforms. SyNECC v1 never writes back.",
  fields: [
    { key: "tree", label: "Prefix", type: "text", mono: true, filter: "text" },
    { key: "length", label: "Length", type: "number", filter: "range" },
    { key: "kind", label: "Kind", type: "select", options: ["Network", "Container"], filter: "select" },
    { key: "name", label: "Name", type: "text", filter: "text" },
    { key: "parent", label: "Inside", type: "text", mono: true, filter: "text" },
    { key: "site", label: "Site", type: "text", filter: "text" },
    { key: "vlan", label: "VLAN", type: "text", filter: "text" },
    { key: "ipv4Pair", label: "IPv4 on the same VLAN", type: "text", mono: true, filter: "text" },
    { key: "addresses", label: "Addresses", type: "number", filter: "range" },
    { key: "aaaa", label: "AAAA records", type: "number", filter: "range" },
    { key: "source", label: "Source", type: "text", filter: "text", inGrid: false }
  ],
  titleOf: r => String(r.network ?? r.tree ?? ""),
  blank: () => ({})
};

export function Ipv6({ api, customerId, onRecordTitle, onDirtyChange }: Common) {
  const { data, error, loading } = useGet<{ items: ApiV6[] }>(api, customerId ? `/customers/${customerId}/ipv6` : undefined);
  const rows = useMemo<Row[]>(() => (data?.items ?? []).map(p => ({
    id: p.id, network: p.network, tree: `${"  ".repeat(Math.min(p.depth, 6))}${p.depth ? "└ " : ""}${p.network}`, length: p.length, kind: p.kind === "container" ? "Container" : "Network",
    name: p.name ?? undefined, parent: p.parent ?? undefined, site: p.site ?? undefined, vlan: p.vlan ?? undefined, ipv4Pair: p.ipv4Pair ?? undefined, addresses: p.addresses, aaaa: p.aaaa, source: p.source
  })), [data]);
  return (
    <>
      {error && <p className="notice error-note">{error}</p>}
      <CrudPage entity={v6Entity} rows={rows} setRows={() => undefined} roleCanEdit={false} title="IPv6 prefixes" loading={loading}
        description="The IPv6 plan as a hierarchy: each prefix with the prefix it sits in, its addresses and AAAA records, and the IPv4 network of the same VLAN and site (dual stack). Prefixes with addresses but no AAAA record are flagged in Issues and conflicts."
        onRecordTitle={onRecordTitle} onDirtyChange={onDirtyChange} />
    </>
  );
}
