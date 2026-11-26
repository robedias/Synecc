/**
 * Loads an import result into the inventory tables for one customer and source (catalogue M04.1, M04.4).
 * Upsert on natural keys (migration 017): an object keeps its id across imports, with first/last seen, a content
 * hash and the platform's own key. Objects missing from the source are removed only after a complete, full run with
 * under 2% failed rows; every creation, change and removal is written to object_change. DHCP options, leases and
 * servers are volatile and replaced per source. The caller runs this inside one transaction, so readers see the
 * old or the new state, never a mix. Runs with the owner connection (import job), never through the API role.
 */
import { formatAddress, ptrToAddress } from "@synecc/ddi-model";
import type { ImportResult } from "@synecc/connectors";

export interface Sql { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }

export interface LoadOptions {
  customerId: string;
  /** Platform instance label, for example "microsoft-ipam:nortura" or "infoblox-nios:wpp-gddi". */
  source: string;
  result: ImportResult;
  connectorId?: string;
  chunkSize?: number;
  /** Skip usage, sites and findings when another source of the same customer loads right after (bulk loads). */
  skipDerived?: boolean;
}

export interface Outcome { created: number; updated: number; unchanged: number; deleted: number }
export interface LoadSummary {
  runId: string; status: "succeeded" | "partial"; subnets: number; ranges: number; addresses: number; records: number; zones: number; devices: number;
  options: number; leases: number; counts: Record<string, Outcome>; failed: number; deletionsSkipped: boolean;
}

/** Rows whose platform reported errors above this share keep the previous objects (no removal). */
export const MAX_FAILED_SHARE = 0.02;

interface Spec {
  table: string; objectType: string; module: string;
  /** Columns of the payload with their SQL type (natural key columns first). */
  cols: [string, string][];
  conflict: string;
  /** Natural key as text, for the change log. */
  naturalKey: string;
}

const META: [string, string][] = [["source_key", "text"], ["disabled", "boolean"], ["source_created_at", "timestamptz"], ["source_updated_at", "timestamptz"]];
const SPECS: Record<string, Spec> = {
  subnet: { table: "ipam_subnet", objectType: "subnet", module: "ipam", conflict: "customer_id, source, view, network", naturalKey: "t.view || '|' || t.network::text",
    cols: [["view", "text"], ["network", "cidr"], ["kind", "text"], ["name", "text"], ["vlan", "text"], ["comment", "text"], ["attributes", "jsonb"], ...META] },
  range: { table: "ddi_range", objectType: "range", module: "dhcp", conflict: "customer_id, source, view, kind, start_ip, end_ip", naturalKey: "t.view || '|' || t.kind || '|' || host(t.start_ip) || '-' || host(t.end_ip)",
    cols: [["view", "text"], ["kind", "text"], ["start_ip", "inet"], ["end_ip", "inet"], ["name", "text"], ["scope", "text"], ["servers", "text[]"], ["attributes", "jsonb"], ...META] },
  address: { table: "ipam_address", objectType: "address", module: "ipam", conflict: "customer_id, source, view, ip, kind", naturalKey: "t.view || '|' || host(t.ip) || '|' || t.kind",
    cols: [["view", "text"], ["ip", "inet"], ["kind", "text"], ["mac", "text"], ["hostname", "text"], ["state", "text"], ["comment", "text"], ["attributes", "jsonb"], ...META] },
  zone: { table: "dns_zone", objectType: "zone", module: "dns", conflict: "customer_id, source, view, fqdn, kind", naturalKey: "t.view || '|' || t.fqdn || '|' || t.kind",
    cols: [["view", "text"], ["fqdn", "text"], ["kind", "text"], ["signed", "boolean"], ["attributes", "jsonb"], ["soa_serial", "bigint"], ["primary_servers", "text[]"], ["secondary_servers", "text[]"],
      ["dynamic_update", "text"], ["ad_integrated", "boolean"], ["aging_enabled", "boolean"], ["no_refresh_hours", "integer"], ["refresh_hours", "integer"], ...META] },
  record: { table: "dns_record", objectType: "record", module: "dns", conflict: "customer_id, source, view, name, type, md5(value)", naturalKey: "t.view || '|' || t.name || '|' || t.type || '|' || left(t.value, 200)",
    cols: [["view", "text"], ["name", "text"], ["type", "text"], ["value", "text"], ["ip", "inet"], ["zone", "text"], ["ttl", "text"], ["ttl_s", "integer"], ["servers", "text[]"],
      ["dynamic", "boolean"], ["aging_timestamp", "timestamptz"], ["last_queried_at", "timestamptz"], ["priority", "integer"], ["weight", "integer"], ["port", "integer"], ...META] },
  device: { table: "device", objectType: "device", module: "devices", conflict: "customer_id, source, hostname", naturalKey: "t.hostname",
    cols: [["hostname", "text"], ["mgmt_ip", "inet"], ["role", "text"], ["vendor", "text"], ["model", "text"], ["os", "text"], ["os_version", "text"], ["serial", "text"], ["site", "text"],
      ["status", "text"], ["last_seen", "timestamptz"], ["end_of_life", "date"], ["licence_expiry", "date"], ["attributes", "jsonb"], ["source_key", "text"]] },
  cmdb: { table: "cmdb_item", objectType: "cmdb", module: "ipam", conflict: "customer_id, source, ci_key", naturalKey: "t.name || ' ' || coalesce(host(t.ip), '')",
    cols: [["ci_key", "text"], ["name", "text"], ["ci_class", "text"], ["ip", "inet"], ["mac", "text"], ["fqdn", "text"], ["site", "text"], ["owner", "text"], ["environment", "text"],
      ["os", "text"], ["status", "text"], ["attributes", "jsonb"], ...META] }
};
const KEY_COLS: Record<string, number> = { subnet: 2, range: 4, address: 3, zone: 3, record: 4, device: 1, cmdb: 1 };

/** Upserts rows of one object type in chunks and returns the outcome counts (and the ids by natural key for devices). */
async function upsert(db: Sql, spec: Spec, rows: Record<string, unknown>[], chunk: number, p: { customerId: string; source: string; run: string; connectorId: string | null; logCreated: boolean }) {
  const outcome: Outcome = { created: 0, updated: 0, unchanged: 0, deleted: 0 };
  const ids: { id: string; nk: string }[] = [];
  if (!rows.length) return { outcome, ids };
  const names = spec.cols.map(([c]) => c);
  const typed = spec.cols.map(([c, t]) => (t.endsWith("[]") ? `${c} jsonb` : `${c} ${t === "cidr" || t === "inet" ? "text" : t}`)).join(", ");
  const select = spec.cols.map(([c, t]) => (t.endsWith("[]") ? `coalesce(ARRAY(SELECT jsonb_array_elements_text(x.${c})), '{}')` : t === "jsonb" ? `coalesce(x.${c}, '{}')` : t === "boolean" && c === "disabled" ? `coalesce(x.${c}, false)` : t === "cidr" || t === "inet" ? `x.${c}::${t}` : `x.${c}`)).join(", ");
  const keyCount = spec.objectType === "device" ? 1 : KEY_COLS[spec.objectType]!;
  const updates = names.slice(keyCount).map(c => `${c} = EXCLUDED.${c}`).join(", ");
  const sql = `WITH x AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(${typed})),
    up AS (
      INSERT INTO synecc.${spec.table} AS t (customer_id, source, import_run_id, connector_id, ${names.join(", ")}, content_hash)
      SELECT $2::uuid, $3, $4::uuid, $5::uuid, ${select}, md5(x::text) FROM x
      ON CONFLICT (${spec.conflict}) DO UPDATE SET ${updates}, import_run_id = EXCLUDED.import_run_id, connector_id = EXCLUDED.connector_id, last_seen_at = now(),
        changed_at = CASE WHEN t.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN now() ELSE t.changed_at END, content_hash = EXCLUDED.content_hash
      RETURNING t.id, (xmax = 0) AS created, (t.changed_at = now()) AS changed, ${spec.naturalKey} AS nk),
    log AS (
      INSERT INTO synecc.object_change (customer_id, import_run_id, source, object_type, object_id, natural_key, change, grant_module)
      SELECT $2::uuid, $4::uuid, $3, '${spec.objectType}', up.id, up.nk, CASE WHEN up.created THEN 'created' ELSE 'updated' END, '${spec.module}'
        FROM up WHERE (up.created AND $6::boolean) OR (NOT up.created AND up.changed)
      RETURNING 1)
    SELECT up.id, up.nk, up.created, up.changed, (SELECT count(*) FROM log) AS logged FROM up`;
  for (let i = 0; i < rows.length; i += chunk) {
    const r = await db.query<{ id: string; nk: string; created: boolean; changed: boolean }>(sql, [JSON.stringify(rows.slice(i, i + chunk)), p.customerId, p.source, p.run, p.connectorId, p.logCreated]);
    for (const x of r.rows) {
      if (x.created) outcome.created++; else if (x.changed) outcome.updated++; else outcome.unchanged++;
      if (spec.objectType === "device") ids.push({ id: x.id, nk: x.nk });
    }
  }
  return { outcome, ids };
}

/** Removes objects of this source that the run did not see, and logs each removal. */
async function removeUnseen(db: Sql, spec: Spec, p: { customerId: string; source: string; run: string }): Promise<number> {
  const r = await db.query<{ n: number }>(`WITH del AS (
      DELETE FROM synecc.${spec.table} t WHERE t.customer_id = $1 AND t.source = $2 AND t.import_run_id IS DISTINCT FROM $3::uuid RETURNING t.id, ${spec.naturalKey} AS nk),
    log AS (INSERT INTO synecc.object_change (customer_id, import_run_id, source, object_type, object_id, natural_key, change, grant_module)
      SELECT $1, $3::uuid, $2, '${spec.objectType}', id, nk, 'deleted', '${spec.module}' FROM del RETURNING 1)
    SELECT count(*)::int AS n FROM log`, [p.customerId, p.source, p.run]);
  return r.rows[0]?.n ?? 0;
}

/** Keeps the first row of each natural key (the importer ledger already counted duplicates). */
function unique<T>(rows: T[], key: (r: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter(r => { const k = key(r); if (seen.has(k)) return false; seen.add(k); return true; });
}

const ttlSeconds = (ttl: string | undefined): number | null => (ttl && /^\d{1,10}$/.test(ttl.trim()) ? Math.min(2147483647, Number(ttl.trim())) : null);

/** Caller wraps this in a transaction (BEGIN/COMMIT) so a failed load leaves the previous state intact. */
export async function loadSnapshot(db: Sql, opts: LoadOptions): Promise<LoadSummary> {
  const { customerId, source, result } = opts;
  // The source label is stored and shown in the UI; keep it to a safe, readable alphabet.
  if (!/^[a-z0-9][a-z0-9._:-]{2,199}$/i.test(source)) throw new Error("Invalid source label: use letters, digits and . _ : -");
  const chunk = opts.chunkSize ?? 5000;
  const s = result.snapshot;
  const mode = result.mode ?? "full";
  const issueCounts: Record<string, number> = {};
  for (const i of result.issues) issueCounts[`${i.severity}:${i.code}`] = (issueCounts[`${i.severity}:${i.code}`] ?? 0) + (i.count ?? 1);
  const totals = { subnets: s.subnets.length, ranges: s.ranges.length, addresses: s.addresses.length, records: s.records.length, zones: s.zones.length,
    ...(s.devices?.length ? { devices: s.devices.length } : {}), ...(s.options?.length ? { options: s.options.length } : {}), ...(s.leases?.length ? { leases: s.leases.length } : {}) };
  const read = Object.values(result.stats).reduce((n, x) => n + x.read, 0);
  const failed = result.issues.filter(i => i.severity === "error").reduce((n, i) => n + (i.count ?? 1), 0);
  const tooManyErrors = read > 0 && failed / read > MAX_FAILED_SHARE;
  const removeMissing = mode === "full" && result.complete !== false && !tooManyErrors;

  const hadPrevious = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.import_run WHERE customer_id = $1 AND source = $2 AND status IN ('succeeded', 'partial')", [customerId, source])).rows[0]!.n > 0;
  const run = (await db.query<{ id: string }>(
    `INSERT INTO synecc.import_run (customer_id, source, platform, stats, issue_counts, totals, connector_id, mode, watermark, api_version)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9::timestamptz, $10) RETURNING id`,
    [customerId, source, s.platform, JSON.stringify(result.stats), JSON.stringify(issueCounts), JSON.stringify(totals), opts.connectorId ?? null, mode, result.watermark ?? null, result.apiVersion ?? null])).rows[0]!.id;
  const p = { customerId, source, run, connectorId: opts.connectorId ?? null, logCreated: hadPrevious };
  const meta = (x: { sourceKey?: string; disabled?: boolean; sourceCreatedAt?: string; sourceUpdatedAt?: string }) =>
    ({ source_key: x.sourceKey ?? null, disabled: x.disabled ?? false, source_created_at: x.sourceCreatedAt ?? null, source_updated_at: x.sourceUpdatedAt ?? null });

  // Failed rows with their raw payload, for support (administrators only).
  const errors = result.issues.filter(i => i.severity === "error").slice(0, 5000)
    .map(i => ({ object_type: i.ref?.file.replace(/^[a-z]+:/, "") ?? "unknown", ref: i.ref ? `${i.ref.file}:${i.ref.line}` : null, code: i.code, message: i.message.slice(0, 2000), raw: i.raw ?? null }));
  for (let i = 0; i < errors.length; i += chunk) {
    await db.query(`INSERT INTO synecc.import_error (import_run_id, customer_id, object_type, ref, code, message, raw)
      SELECT $2::uuid, $3::uuid, x.object_type, x.ref, x.code, x.message, x.raw FROM jsonb_to_recordset($1::jsonb) AS x(object_type text, ref text, code text, message text, raw jsonb)`,
      [JSON.stringify(errors.slice(i, i + chunk)), run, customerId]);
  }

  const counts: Record<string, Outcome> = {};
  const subnets = unique(s.subnets, n => `${n.view ?? ""}|${n.network}`)
    .map(n => ({ view: n.view ?? "", network: n.network, kind: n.kind, name: n.name ?? null, vlan: n.vlan ?? null, comment: n.comment ?? null, attributes: n.attributes, ...meta(n) }));
  counts.subnet = (await upsert(db, SPECS.subnet!, subnets, chunk, p)).outcome;

  const ranges = unique(s.ranges, r => `${r.view ?? ""}|${r.kind}|${r.start}|${r.end}`)
    .map(r => ({ view: r.view ?? "", kind: r.kind, start_ip: r.start, end_ip: r.end, name: r.name ?? null, scope: r.scope ?? null, servers: r.servers, attributes: r.attributes ?? {}, ...meta(r) }));
  counts.range = (await upsert(db, SPECS.range!, ranges, chunk, p)).outcome;

  const addresses = unique(s.addresses, a => `${a.view ?? ""}|${a.ip}|${a.kind}`)
    .map(a => ({ view: a.view ?? "", ip: a.ip, kind: a.kind, mac: a.mac ?? null, hostname: a.hostname ?? null, state: a.state ?? null, comment: a.comment ?? null, attributes: a.attributes ?? {}, ...meta(a) }));
  counts.address = (await upsert(db, SPECS.address!, addresses, chunk, p)).outcome;

  const zones = unique(s.zones, z => `${z.view ?? ""}|${z.fqdn}|${z.kind}`)
    .map(z => ({ view: z.view ?? "", fqdn: z.fqdn, kind: z.kind, signed: z.signed ?? null, attributes: z.attributes ?? {}, soa_serial: z.soaSerial ?? null,
      primary_servers: z.primaryServers ?? [], secondary_servers: z.secondaryServers ?? [], dynamic_update: z.dynamicUpdate ?? null, ad_integrated: z.adIntegrated ?? null,
      aging_enabled: z.agingEnabled ?? null, no_refresh_hours: z.noRefreshHours ?? null, refresh_hours: z.refreshHours ?? null, ...meta(z) }));
  counts.zone = (await upsert(db, SPECS.zone!, zones, chunk, p)).outcome;

  const records = unique(s.records.map(r => ({ ...r, value: r.value.slice(0, 4000) })), r => `${r.view ?? ""}|${r.name}|${r.type}|${r.value}`).map(r => {
    let ip: string | null = null;
    if (r.type === "A" || r.type === "AAAA") ip = r.value;
    else if (r.type === "PTR") { const x = ptrToAddress(r.name); ip = x ? formatAddress(x.value, x.family) : null; }
    return { view: r.view ?? "", name: r.name, type: r.type, value: r.value, ip, zone: r.zone ?? null, ttl: r.ttl ?? null, ttl_s: ttlSeconds(r.ttl), servers: r.servers,
      dynamic: r.dynamic ?? false, aging_timestamp: r.agingTimestamp ?? null, last_queried_at: r.lastQueried ?? null, priority: r.priority ?? null, weight: r.weight ?? null, port: r.port ?? null, ...meta(r) };
  });
  counts.record = (await upsert(db, SPECS.record!, records, chunk, p)).outcome;

  // Devices keep their id; their interfaces are replaced with each run.
  const devices = unique(s.devices ?? [], d => d.hostname);
  const dv = await upsert(db, SPECS.device!, devices.map(d => ({ hostname: d.hostname, mgmt_ip: d.mgmtIp ?? null, role: d.role, vendor: d.vendor ?? null, model: d.model ?? null, os: d.os ?? null,
    os_version: d.osVersion ?? null, serial: d.serial ?? null, site: d.site ?? null, status: d.status ?? "unknown", last_seen: d.lastSeen ?? null, end_of_life: d.endOfLife ?? null,
    licence_expiry: d.licenceExpiry ?? null, attributes: d.attributes ?? {}, source_key: d.sourceKey ?? null })), chunk, p);
  counts.device = dv.outcome;
  if (dv.ids.length) {
    const byHost = new Map(dv.ids.map(x => [x.nk, x.id]));
    await db.query("DELETE FROM synecc.device_interface WHERE device_id = ANY ($1::uuid[])", [dv.ids.map(x => x.id)]);
    const interfaces = devices.flatMap(d => (d.interfaces ?? []).map(i => ({ device_id: byHost.get(d.hostname), name: i.name, ip: i.ip ?? null, mac: i.mac ?? null, vlan: i.vlan ?? null, status: i.status ?? "unknown", description: i.description ?? null })));
    for (let i = 0; i < interfaces.length; i += chunk) {
      await db.query(`INSERT INTO synecc.device_interface (customer_id, device_id, name, ip, mac, vlan, status, description)
        SELECT $2::uuid, x.device_id, x.name, x.ip::inet, x.mac, x.vlan, x.status, x.description
          FROM jsonb_to_recordset($1::jsonb) AS x(device_id uuid, name text, ip text, mac text, vlan text, status text, description text)`, [JSON.stringify(interfaces.slice(i, i + chunk)), customerId]);
    }
  }

  // CMDB configuration items (M04.6).
  const cmdb = unique(s.cmdbItems ?? [], c => c.ciKey).map(c => ({ ci_key: c.ciKey, name: c.name, ci_class: c.ciClass ?? null, ip: c.ip ?? null, mac: c.mac ?? null, fqdn: c.fqdn ?? null,
    site: c.site ?? null, owner: c.owner ?? null, environment: c.environment ?? null, os: c.os ?? null, status: c.status ?? null, attributes: c.attributes ?? {}, ...meta(c) }));
  counts.cmdb = (await upsert(db, SPECS.cmdb!, cmdb, chunk, p)).outcome;

  // Removal of what the source no longer has: only after a complete full run with few errors.
  if (removeMissing) {
    for (const k of ["subnet", "range", "address", "zone", "record", "device", "cmdb"]) counts[k]!.deleted = await removeUnseen(db, SPECS[k]!, p);
  }

  // DHCP options, leases and servers: volatile, replaced per source (full runs only).
  const options = (s.options ?? []).map(o => ({ level: o.level, network: o.network ?? null, ip: o.ip ?? null, target: o.target ?? null, server: o.server ?? null,
    vendor_class: o.vendorClass ?? null, user_class: o.userClass ?? null, code: o.code, name: o.name ?? null, value: o.value.slice(0, 4000) }));
  const leases = (s.leases ?? []).map(l => ({ ip: l.ip, mac: l.mac ?? null, client_id: l.clientId ?? null, hostname: l.hostname ?? null, state: l.state,
    starts: l.starts ?? null, ends: l.ends ?? null, server: l.server ?? null }));
  if (mode === "full") {
    for (const t of ["dhcp_option", "dhcp_lease", "ddi_server"]) await db.query(`DELETE FROM synecc.${t} WHERE customer_id = $1 AND source = $2`, [customerId, source]);
    const ins = async (sql: string, rows: object[]) => { for (let i = 0; i < rows.length; i += chunk) await db.query(sql, [JSON.stringify(rows.slice(i, i + chunk)), customerId, source, run]); };
    await ins(`INSERT INTO synecc.dhcp_option (customer_id, source, import_run_id, level, network, ip, target, server, vendor_class, user_class, code, name, value)
      SELECT $2::uuid, $3, $4::uuid, x.level, x.network::cidr, x.ip::inet, x.target, x.server, x.vendor_class, x.user_class, x.code, x.name, x.value
        FROM jsonb_to_recordset($1::jsonb) AS x(level text, network text, ip text, target text, server text, vendor_class text, user_class text, code int, name text, value text)`, options);
    await ins(`INSERT INTO synecc.dhcp_lease (customer_id, source, import_run_id, ip, mac, client_id, hostname, state, starts, ends, server)
      SELECT $2::uuid, $3, $4::uuid, x.ip::inet, x.mac, x.client_id, x.hostname, x.state, x.starts::timestamptz, x.ends::timestamptz, x.server
        FROM jsonb_to_recordset($1::jsonb) AS x(ip text, mac text, client_id text, hostname text, state text, starts text, ends text, server text)`, leases);
    // Servers: those the platform listed, plus every server name the objects mention (role inferred).
    const servers = new Map<string, { name: string; address: string | null; roles: Set<string>; version: string | null; failover_name: string | null; failover_partner: string | null; failover_mode: string | null; failover_state: string | null }>();
    const add = (name: string | undefined, role: string) => {
      const n = name?.trim(); if (!n) return;
      const k = n.toLowerCase();
      const e = servers.get(k) ?? { name: n, address: null, roles: new Set<string>(), version: null, failover_name: null, failover_partner: null, failover_mode: null, failover_state: null };
      e.roles.add(role); servers.set(k, e);
    };
    for (const v of s.servers ?? []) {
      v.roles.forEach(r => add(v.name, r));
      const e = servers.get(v.name.trim().toLowerCase());
      if (e) Object.assign(e, { address: v.address ?? null, version: v.version ?? null, failover_name: v.failover?.name ?? null, failover_partner: v.failover?.partner ?? null, failover_mode: v.failover?.mode ?? null, failover_state: v.failover?.state ?? null });
    }
    for (const r of s.ranges) if (r.kind === "dhcp") r.servers.forEach(n => add(n, "dhcp"));
    for (const r of s.records) r.servers.forEach(n => add(n, "dns"));
    for (const o of s.options ?? []) add(o.server, "dhcp");
    for (const l of s.leases ?? []) if (l.server && !/^\d+\.\d+\.\d+\.\d+$/.test(l.server)) add(l.server, "dhcp");
    await ins(`INSERT INTO synecc.ddi_server (customer_id, source, name, address, roles, version, failover_name, failover_partner, failover_mode, failover_state)
      SELECT $2::uuid, $3, x.name, x.address::inet, coalesce(ARRAY(SELECT jsonb_array_elements_text(x.roles)), '{}'), x.version, x.failover_name, x.failover_partner, x.failover_mode, x.failover_state
        FROM jsonb_to_recordset($1::jsonb) AS x(name text, address text, roles jsonb, version text, failover_name text, failover_partner text, failover_mode text, failover_state text)
       WHERE $4::uuid IS NOT NULL`, [...servers.values()].map(v => ({ ...v, roles: [...v.roles].sort() })));
  }

  if (!opts.skipDerived) await refreshDerived(db, customerId);
  const status = removeMissing || mode === "incremental" ? "succeeded" : "partial";
  const message = tooManyErrors ? `${failed} of ${read} rows failed (over ${MAX_FAILED_SHARE * 100}%): nothing was removed` : result.complete === false ? "The fetch stopped early: nothing was removed" : null;
  await db.query("UPDATE synecc.import_run SET status = $2, finished_at = now(), counts = $3::jsonb, message = $4 WHERE id = $1", [run, status, JSON.stringify({ ...counts, failed }), message]);
  return { runId: run, status, subnets: subnets.length, ranges: ranges.length, addresses: addresses.length, records: records.length, zones: zones.length, devices: devices.length,
    options: options.length, leases: leases.length, counts, failed, deletionsSkipped: !removeMissing };
}

/** Everything computed from the whole customer after a load: usage, spaces, sites, links, findings, alerts, daily history. */
export async function refreshDerived(db: Sql, customerId: string): Promise<void> {
  await db.query("SELECT synecc.refresh_subnet_usage($1)", [customerId]);
  await db.query("SELECT synecc.refresh_spaces($1)", [customerId]);
  // Sites (M09.2): location from attributes, then every object tied to its site, VLANs rebuilt.
  await db.query("SELECT synecc.refresh_sites($1)", [customerId]);
  await db.query("SELECT synecc.refresh_links($1)", [customerId]);
  await db.query("SELECT synecc.refresh_cmdb_links($1)", [customerId]);
  // Checks run once per load and are stored with their lifecycle (open, acknowledged, accepted risk).
  await db.query("SELECT synecc.refresh_findings($1)", [customerId]);
  // Alert rules (M14.1) run on the fresh findings and usage.
  await db.query("SELECT synecc.evaluate_alerts($1)", [customerId]);
  await db.query("SELECT synecc.snapshot_utilisation($1)", [customerId]);
}
