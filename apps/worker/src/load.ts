/**
 * Loads an import result into the inventory tables for one customer and source (catalogue M04.1, M04.4).
 * Replace-per-source: inside one transaction the previous rows of that (customer, source) are deleted and the new
 * snapshot is inserted, so readers see either the old or the new snapshot, never a mix.
 * Runs with the owner connection (import job), never through the API role.
 */
import { randomUUID } from "node:crypto";
import { formatAddress, ptrToAddress } from "@synecc/ddi-model";
import type { ImportResult } from "@synecc/connectors";

export interface Sql { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }

export interface LoadOptions {
  customerId: string;
  /** Platform instance label, for example "microsoft-ipam:nortura" or "infoblox-nios:wpp-gddi". */
  source: string;
  result: ImportResult;
  chunkSize?: number;
  /** Skip subnet usage and findings when another source of the same customer loads right after (bulk loads). */
  skipDerived?: boolean;
}

export interface LoadSummary { runId: string; subnets: number; ranges: number; addresses: number; records: number; zones: number; devices: number; options: number; leases: number }

/** Inserts rows in chunks; $1 is the JSON array, $2 the customer, $3 the source, $4 the import run. */
async function insertJson(db: Sql, sql: string, rows: readonly object[], chunk: number, keys: [string, string, string]): Promise<void> {
  for (let i = 0; i < rows.length; i += chunk) await db.query(sql, [JSON.stringify(rows.slice(i, i + chunk)), ...keys]);
}

/** Caller wraps this in a transaction (BEGIN/COMMIT) so a failed load leaves the previous snapshot intact. */
export async function loadSnapshot(db: Sql, opts: LoadOptions): Promise<LoadSummary> {
  const { customerId, source, result } = opts;
  // The source label is stored and shown in the UI; keep it to a safe, readable alphabet.
  if (!/^[a-z0-9][a-z0-9._:-]{2,199}$/i.test(source)) throw new Error("Invalid source label: use letters, digits and . _ : -");
  const chunk = opts.chunkSize ?? 5000;
  const s = result.snapshot;
  const issueCounts: Record<string, number> = {};
  for (const i of result.issues) issueCounts[`${i.severity}:${i.code}`] = (issueCounts[`${i.severity}:${i.code}`] ?? 0) + (i.count ?? 1);
  const totals = { subnets: s.subnets.length, ranges: s.ranges.length, addresses: s.addresses.length, records: s.records.length, zones: s.zones.length,
    ...(s.devices?.length ? { devices: s.devices.length } : {}), ...(s.options?.length ? { options: s.options.length } : {}), ...(s.leases?.length ? { leases: s.leases.length } : {}) };

  const run = (await db.query<{ id: string }>(
    "INSERT INTO synecc.import_run (customer_id, source, platform, stats, issue_counts, totals) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb) RETURNING id",
    [customerId, source, s.platform, JSON.stringify(result.stats), JSON.stringify(issueCounts), JSON.stringify(totals)])).rows[0]!.id;

  const keys: [string, string, string] = [customerId, source, run];
  for (const t of ["ipam_subnet", "ddi_range", "ipam_address", "dns_record", "dns_zone", "device", "dhcp_option", "dhcp_lease"]) {
    await db.query(`DELETE FROM synecc.${t} WHERE customer_id = $1 AND source = $2`, [customerId, source]);
  }

  // Duplicate (view, network) pairs inside one source keep the first row; the import ledger already reported them.
  const seenSubnet = new Set<string>();
  const subnets = s.subnets.filter(n => { const k = `${n.view ?? ""}|${n.network}`; if (seenSubnet.has(k)) return false; seenSubnet.add(k); return true; })
    .map(n => ({ network: n.network, kind: n.kind, name: n.name ?? null, view: n.view ?? "", vlan: n.vlan ?? null, comment: n.comment ?? null, attributes: n.attributes }));
  await insertJson(db, `INSERT INTO synecc.ipam_subnet (customer_id, source, import_run_id, network, kind, name, view, vlan, comment, attributes)
    SELECT $2::uuid, $3, $4::uuid, x.network::cidr, x.kind, x.name, x.view, x.vlan, x.comment, coalesce(x.attributes, '{}')
      FROM jsonb_to_recordset($1::jsonb) AS x(network text, kind text, name text, view text, vlan text, comment text, attributes jsonb)`, subnets, chunk, keys);

  await insertJson(db, `INSERT INTO synecc.ddi_range (customer_id, source, import_run_id, kind, start_ip, end_ip, name, scope, view, servers)
    SELECT $2::uuid, $3, $4::uuid, x.kind, x.start_ip::inet, x.end_ip::inet, x.name, x.scope, x.view,
           coalesce(ARRAY(SELECT jsonb_array_elements_text(x.servers)), '{}')
      FROM jsonb_to_recordset($1::jsonb) AS x(kind text, start_ip text, end_ip text, name text, scope text, view text, servers jsonb)`,
    s.ranges.map(r => ({ kind: r.kind, start_ip: r.start, end_ip: r.end, name: r.name ?? null, scope: r.scope ?? null, view: r.view ?? "", servers: r.servers })), chunk, keys);

  await insertJson(db, `INSERT INTO synecc.ipam_address (customer_id, source, import_run_id, ip, kind, mac, hostname, view, state, comment)
    SELECT $2::uuid, $3, $4::uuid, x.ip::inet, x.kind, x.mac, x.hostname, x.view, x.state, x.comment
      FROM jsonb_to_recordset($1::jsonb) AS x(ip text, kind text, mac text, hostname text, view text, state text, comment text)`,
    s.addresses.map(a => ({ ip: a.ip, kind: a.kind, mac: a.mac ?? null, hostname: a.hostname ?? null, view: a.view ?? "", state: a.state ?? null, comment: a.comment ?? null })), chunk, keys);

  await insertJson(db, `INSERT INTO synecc.dns_record (customer_id, source, import_run_id, name, type, value, ip, zone, view, ttl, servers)
    SELECT $2::uuid, $3, $4::uuid, x.name, x.type, x.value, x.ip::inet, x.zone, x.view, x.ttl,
           coalesce(ARRAY(SELECT jsonb_array_elements_text(x.servers)), '{}')
      FROM jsonb_to_recordset($1::jsonb) AS x(name text, type text, value text, ip text, zone text, view text, ttl text, servers jsonb)`,
    s.records.map(r => {
      let ip: string | null = null;
      if (r.type === "A" || r.type === "AAAA") ip = r.value;
      else if (r.type === "PTR") { const p = ptrToAddress(r.name); ip = p ? formatAddress(p.value, p.family) : null; }
      return { name: r.name, type: r.type, value: r.value.slice(0, 4000), ip, zone: r.zone ?? null, view: r.view ?? "", ttl: r.ttl ?? null, servers: r.servers };
    }), chunk, keys);

  await insertJson(db, `INSERT INTO synecc.dns_zone (customer_id, source, import_run_id, fqdn, kind, view, signed)
    SELECT $2::uuid, $3, $4::uuid, x.fqdn, x.kind, x.view, x.signed
      FROM jsonb_to_recordset($1::jsonb) AS x(fqdn text, kind text, view text, signed boolean)`,
    s.zones.map(z => ({ fqdn: z.fqdn, kind: z.kind, view: z.view ?? "", signed: z.signed ?? null })), chunk, keys);

  // Devices and their interfaces (ids made here so interfaces can point at their device in the same load).
  const devices = (s.devices ?? []).map(d => ({ ...d, id: randomUUID() }));
  await insertJson(db, `INSERT INTO synecc.device (id, customer_id, source, import_run_id, hostname, mgmt_ip, role, vendor, model, os, os_version, serial, site, status, last_seen, end_of_life, licence_expiry, attributes)
    SELECT x.id, $2::uuid, $3, $4::uuid, x.hostname, x.mgmt_ip::inet, x.role, x.vendor, x.model, x.os, x.os_version, x.serial, x.site, coalesce(x.status, 'unknown'),
           x.last_seen::timestamptz, x.end_of_life::date, x.licence_expiry::date, coalesce(x.attributes, '{}')
      FROM jsonb_to_recordset($1::jsonb) AS x(id uuid, hostname text, mgmt_ip text, role text, vendor text, model text, os text, os_version text, serial text, site text,
           status text, last_seen text, end_of_life text, licence_expiry text, attributes jsonb)`,
    devices.map(d => ({ id: d.id, hostname: d.hostname, mgmt_ip: d.mgmtIp ?? null, role: d.role, vendor: d.vendor ?? null, model: d.model ?? null, os: d.os ?? null,
      os_version: d.osVersion ?? null, serial: d.serial ?? null, site: d.site ?? null, status: d.status ?? null, last_seen: d.lastSeen ?? null,
      end_of_life: d.endOfLife ?? null, licence_expiry: d.licenceExpiry ?? null, attributes: d.attributes ?? {} })), chunk, keys);
  const interfaces = devices.flatMap(d => (d.interfaces ?? []).map(i => ({ device_id: d.id, name: i.name, ip: i.ip ?? null, mac: i.mac ?? null, vlan: i.vlan ?? null, status: i.status ?? "unknown", description: i.description ?? null })));
  await insertJson(db, `INSERT INTO synecc.device_interface (customer_id, device_id, name, ip, mac, vlan, status, description)
    SELECT $2::uuid, x.device_id, x.name, x.ip::inet, x.mac, x.vlan, x.status, x.description
      FROM jsonb_to_recordset($1::jsonb) AS x(device_id uuid, name text, ip text, mac text, vlan text, status text, description text)
     WHERE $3::text IS NOT NULL AND $4::uuid IS NOT NULL`, interfaces, chunk, keys);

  // DHCP options and leases (M06.3, M06.5).
  const options = (s.options ?? []).map(o => ({ level: o.level, network: o.network ?? null, ip: o.ip ?? null, target: o.target ?? null, server: o.server ?? null,
    vendor_class: o.vendorClass ?? null, user_class: o.userClass ?? null, code: o.code, name: o.name ?? null, value: o.value.slice(0, 4000) }));
  await insertJson(db, `INSERT INTO synecc.dhcp_option (customer_id, source, import_run_id, level, network, ip, target, server, vendor_class, user_class, code, name, value)
    SELECT $2::uuid, $3, $4::uuid, x.level, x.network::cidr, x.ip::inet, x.target, x.server, x.vendor_class, x.user_class, x.code, x.name, x.value
      FROM jsonb_to_recordset($1::jsonb) AS x(level text, network text, ip text, target text, server text, vendor_class text, user_class text, code int, name text, value text)`, options, chunk, keys);
  const leases = (s.leases ?? []).map(l => ({ ip: l.ip, mac: l.mac ?? null, client_id: l.clientId ?? null, hostname: l.hostname ?? null, state: l.state,
    starts: l.starts ?? null, ends: l.ends ?? null, server: l.server ?? null }));
  await insertJson(db, `INSERT INTO synecc.dhcp_lease (customer_id, source, import_run_id, ip, mac, client_id, hostname, state, starts, ends, server)
    SELECT $2::uuid, $3, $4::uuid, x.ip::inet, x.mac, x.client_id, x.hostname, x.state, x.starts::timestamptz, x.ends::timestamptz, x.server
      FROM jsonb_to_recordset($1::jsonb) AS x(ip text, mac text, client_id text, hostname text, state text, starts text, ends text, server text)`, leases, chunk, keys);

  // Subnet usage spans every source of the customer, so refresh it for the whole customer.
  if (!opts.skipDerived) {
    await db.query("SELECT synecc.refresh_subnet_usage($1)", [customerId]);
    // Sites (M09.2): location from attributes, then every object tied to its site, VLANs rebuilt.
    await db.query("SELECT synecc.refresh_sites($1)", [customerId]);
    // Hygiene checks (M05.4, M06.4, M07) run once per load and are stored for instant screens and dashboards.
    await db.query("SELECT synecc.refresh_findings($1)", [customerId]);
    // Alert rules (M14.1) run on the fresh findings and usage.
    await db.query("SELECT synecc.evaluate_alerts($1)", [customerId]);
  }
  await db.query("UPDATE synecc.import_run SET status = 'succeeded', finished_at = now() WHERE id = $1", [run]);
  return { runId: run, subnets: subnets.length, ranges: s.ranges.length, addresses: s.addresses.length, records: s.records.length, zones: s.zones.length, devices: devices.length, options: options.length, leases: leases.length };
}

