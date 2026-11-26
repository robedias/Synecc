/**
 * Inventory API (catalogue M05.2, M05.7, M07.1, M04.4): imported subnets, zones and import runs per customer,
 * and the correlated endpoints of one subnet. Read-only (v1). Row-level security filters every query by
 * customer AND module; the API only adds clear 403/404 answers on top.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { correlate, type AddressRecord, type DnsRecord } from "@synecc/ddi-model";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";

const customerParams = z.object({ id: z.uuid() });
const subnetParams = z.object({ id: z.uuid(), subnetId: z.uuid() });
const MAX_ENDPOINTS = 20000;

async function access(q: Queryable, customerId: string): Promise<{ ipam: boolean; dns: boolean; dhcp: boolean }> {
  const seen = await q.query("SELECT 1 FROM synecc.customer WHERE id = $1", [customerId]);
  if (!seen.rows.length) throw new ApiError(404, "NOT_FOUND", "Customer not found");
  const r = await q.query<{ ipam: boolean; dns: boolean; dhcp: boolean }>(
    "SELECT synecc.can_read($1, 'ipam') AS ipam, synecc.can_read($1, 'dns') AS dns, synecc.can_read($1, 'dhcp') AS dhcp", [customerId]);
  return r.rows[0] ?? { ipam: false, dns: false, dhcp: false };
}

export function registerInventory(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };

  app.get("/api/v1/customers/:id/subnets", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    if (!a.ipam) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no IPAM access for this customer");
    const r = await q.query(`SELECT s.id, s.network::text AS network, s.kind, s.name, s.view, s.vlan, s.comment, s.source, s.attributes,
        s.used_addresses AS used, s.location, s.site_id AS "siteId", st.name AS "siteName",
        CASE WHEN family(s.network) = 4 AND masklen(s.network) <= 30 THEN (2 ^ (32 - masklen(s.network)) - 2)::bigint
             WHEN family(s.network) = 4 THEN (2 ^ (32 - masklen(s.network)))::bigint END AS usable,
        f.codes, coalesce(f.n, 0)::int AS findings, f.worst
      FROM synecc.ipam_subnet s
      LEFT JOIN synecc.site st ON st.id = s.site_id
      LEFT JOIN (SELECT object_id, count(*) AS n, array_agg(DISTINCT code) AS codes,
                        min(CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END) AS worst
                   FROM synecc.finding WHERE customer_id = $1 AND object_type = 'subnet' GROUP BY object_id) f ON f.object_id = s.id
      WHERE s.customer_id = $1 ORDER BY s.network`, [id]);
    return { items: r.rows };
  }));

  /** M05.4, M06.4, M07: stored hygiene findings (RLS shows only granted modules). */
  app.get("/api/v1/customers/:id/findings", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const f = z.object({ code: z.string().regex(/^[A-Z0-9_]{3,60}$/).optional(), prefix: z.string().regex(/^M\d{2}(\.\d)?$/).optional() }).parse(req.query);
    const summary = (await q.query(`SELECT code, severity, catalog_ref AS "catalogRef", count(*)::int AS count FROM synecc.finding
      WHERE customer_id = $1 GROUP BY 1, 2, 3 ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, 4 DESC`, [id])).rows;
    const items = (await q.query(`SELECT f.id, f.code, f.severity, f.catalog_ref AS "catalogRef", f.object_type AS "objectType", f.object_id AS "objectId", f.subject, f.detail, f.sources,
        f.status, f.first_seen_at AS "firstSeenAt", f.last_seen_at AS "lastSeenAt", f.comment, f.acknowledged_at AS "acknowledgedAt", p.display_name AS "acknowledgedBy",
        s.expires_at AS "acceptedUntil", synecc.can_operate(f.customer_id, f.grant_module) AS "canAct"
      FROM synecc.finding f LEFT JOIN synecc.person p ON p.id = f.acknowledged_by LEFT JOIN synecc.finding_suppression s ON s.id = f.suppression_id
      WHERE f.customer_id = $1 AND ($2::text IS NULL OR f.code = $2) AND ($3::text IS NULL OR f.catalog_ref LIKE $3 || '%')
      ORDER BY CASE f.severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, f.code, f.subject LIMIT 20000`, [id, f.code ?? null, f.prefix ?? null])).rows;
    return { summary, items, truncated: items.length >= 20000 };
  }));

  /** Finding lifecycle (research brief P0.2): acknowledge, reopen, or accept the risk until a date (operators). */
  app.post("/api/v1/customers/:id/findings/:findingId/status", req => run(req, async q => {
    const { id, findingId } = z.object({ id: z.uuid(), findingId: z.uuid() }).parse(req.params);
    const b = z.object({ status: z.enum(["open", "acknowledged", "accepted_risk"]), comment: z.string().trim().max(2000).optional(), until: z.iso.datetime({ offset: true }).or(z.iso.date()).optional() }).strict().parse(req.body);
    await access(q, id);
    const owned = (await q.query("SELECT 1 FROM synecc.finding WHERE id = $1 AND customer_id = $2", [findingId, id])).rows.length;
    if (!owned) throw new ApiError(404, "NOT_FOUND", "Finding not found");
    await q.query("SELECT synecc.set_finding_status($1, $2, $3, $4::timestamptz)", [findingId, b.status, b.comment ?? null, b.until ?? null]).catch((e: unknown) => {
      const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
      if (code === "22023") throw new ApiError(400, "INVALID_VALUE", "Accepting a risk needs a reason and an expiry date within a year");
      if (code === "42501") throw new ApiError(403, "FORBIDDEN", "Only operators of this module can change findings");
      if (code === "P0002") throw new ApiError(404, "NOT_FOUND", "Finding not found");
      throw e;
    });
    return (await q.query(`SELECT f.id, f.status, f.comment, s.expires_at AS "acceptedUntil" FROM synecc.finding f LEFT JOIN synecc.finding_suppression s ON s.id = f.suppression_id WHERE f.id = $1`, [findingId])).rows[0];
  }));

  /** Resolved findings (moved out when the problem disappeared) and accepted risks. */
  app.get("/api/v1/customers/:id/findings/history", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const history = (await q.query(`SELECT id::text, code, severity, object_type AS "objectType", subject, detail, status, comment, first_seen_at AS "firstSeenAt", resolved_at AS "resolvedAt"
      FROM synecc.finding_history WHERE customer_id = $1 ORDER BY resolved_at DESC LIMIT 2000`, [id])).rows;
    const suppressions = (await q.query(`SELECT s.id, s.code, s.subject_pattern AS "subjectPattern", s.reason, s.created_at AS "createdAt", s.expires_at AS "expiresAt", p.display_name AS "createdBy"
      FROM synecc.finding_suppression s LEFT JOIN synecc.person p ON p.id = s.created_by WHERE s.customer_id = $1 ORDER BY s.expires_at DESC LIMIT 2000`, [id])).rows;
    return { history, suppressions };
  }));

  /** Import runs with outcome counts (M04.4) and, for administrators, the failed rows with their raw payload. */
  app.get("/api/v1/customers/:id/imports/:runId/errors", req => run(req, async q => {
    const { id, runId } = z.object({ id: z.uuid(), runId: z.uuid() }).parse(req.params);
    if (!(await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok")).rows[0]?.ok) throw new ApiError(403, "FORBIDDEN", "Import errors are for platform administrators");
    const items = (await q.query(`SELECT id::text, object_type AS "objectType", ref, code, message, raw FROM synecc.import_error WHERE customer_id = $1 AND import_run_id = $2 ORDER BY id LIMIT 5000`, [id, runId])).rows;
    return { items };
  }));

  /** Change log of the inventory from import to import (research brief P1.10), filtered by module grants. */
  app.get("/api/v1/customers/:id/changes", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const f = z.object({ runId: z.uuid().optional(), objectId: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(20000).default(2000) }).parse(req.query);
    const items = (await q.query(`SELECT id::text, at, source, object_type AS "objectType", object_id AS "objectId", natural_key AS "naturalKey", change, import_run_id AS "runId"
      FROM synecc.object_change WHERE customer_id = $1 AND ($2::uuid IS NULL OR import_run_id = $2) AND ($3::uuid IS NULL OR object_id = $3) ORDER BY id DESC LIMIT $4`,
      [id, f.runId ?? null, f.objectId ?? null, f.limit])).rows;
    return { items };
  }));

  /** DHCP and DNS servers with failover state (M06.4). */
  app.get("/api/v1/customers/:id/servers", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    if (!a.dhcp && !a.dns) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no DHCP or DNS access for this customer");
    const items = (await q.query(`SELECT v.id, v.name, host(v.address) AS address, v.roles, v.version, v.failover_name AS "failoverName", v.failover_partner AS "failoverPartner",
        v.failover_mode AS "failoverMode", v.failover_state AS "failoverState", v.source,
        (SELECT count(*)::int FROM synecc.ddi_range r WHERE r.customer_id = v.customer_id AND r.kind = 'dhcp' AND lower(v.name) = ANY (SELECT lower(x) FROM unnest(r.servers) x)) AS ranges,
        (SELECT count(*)::int FROM synecc.dhcp_lease l WHERE l.customer_id = v.customer_id AND lower(l.server) = lower(v.name) AND l.state = 'active') AS leases
      FROM synecc.ddi_server v WHERE v.customer_id = $1 ORDER BY v.name`, [id])).rows;
    return { items };
  }));

  /** Utilisation history (research brief P1.10): one value per day for the customer, a site, a subnet or a range. */
  app.get("/api/v1/customers/:id/utilisation", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const f = z.object({ objectType: z.enum(["customer", "site", "subnet", "range"]).default("customer"), objectId: z.uuid().optional(), days: z.coerce.number().int().min(1).max(730).default(90) }).parse(req.query);
    const items = (await q.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, used, size, label FROM synecc.utilisation_snapshot
      WHERE customer_id = $1 AND object_type = $2 AND object_id = coalesce($3::uuid, $1) AND day > current_date - $4::int ORDER BY day`, [id, f.objectType, f.objectId ?? null, f.days])).rows;
    return { items };
  }));

  /** M04.6: CMDB configuration items with their network, site and findings (IPAM or Devices grant). */
  app.get("/api/v1/customers/:id/cmdb", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const ok = (await q.query<{ ok: boolean }>("SELECT synecc.can_read($1, 'ipam') OR synecc.can_read($1, 'devices') AS ok", [id])).rows[0]?.ok;
    if (!ok) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no IPAM or Devices access for this customer");
    const items = (await q.query(`SELECT c.id, c.ci_key AS "ciKey", c.name, c.ci_class AS "ciClass", host(c.ip) AS ip, c.mac, c.fqdn, c.site, c.owner, c.environment, c.os, c.status, c.source,
        s.network::text AS subnet, st.name AS "networkSite",
        (SELECT array_agg(DISTINCT d.name) FROM synecc.dns_record d WHERE d.customer_id = c.customer_id AND d.type IN ('A', 'AAAA') AND d.ip = c.ip) AS dns,
        (SELECT array_agg(DISTINCT f.code) FROM synecc.finding f WHERE f.customer_id = c.customer_id AND f.object_id = c.id) AS codes
      FROM synecc.cmdb_item c LEFT JOIN synecc.ipam_subnet s ON s.id = c.subnet_id LEFT JOIN synecc.site st ON st.id = s.site_id
      WHERE c.customer_id = $1 ORDER BY c.name LIMIT 20000`, [id])).rows;
    return { items };
  }));

  /** M06.1: DHCP ranges with size and addresses in use inside them. */
  app.get("/api/v1/customers/:id/ranges", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    if (!a.dhcp && !a.ipam) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no DHCP access for this customer");
    const r = await q.query(`SELECT r.id, r.kind, host(r.start_ip) AS "start", host(r.end_ip) AS "end", r.name, r.scope, r.servers, r.source,
        (r.end_ip - r.start_ip + 1)::bigint AS size,
        (SELECT count(DISTINCT x.ip) FROM synecc.ipam_address x WHERE x.customer_id = r.customer_id AND x.ip >= r.start_ip AND x.ip <= r.end_ip AND family(x.ip) = family(r.start_ip))::int AS used,
        (SELECT count(*) FROM synecc.finding f WHERE f.customer_id = r.customer_id AND f.object_id = r.id)::int AS findings
      FROM synecc.ddi_range r WHERE r.customer_id = $1 ORDER BY r.start_ip`, [id]);
    return { items: r.rows };
  }));

  /** M07.2: DNS records, searched on the server (large customers have hundreds of thousands). */
  app.get("/api/v1/customers/:id/records", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    if (!a.dns) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no DNS access for this customer");
    const f = z.object({ q: z.string().max(100).optional(), type: z.string().regex(/^[A-Z0-9]{1,10}$/).optional(), limit: z.coerce.number().int().min(1).max(20000).default(5000) }).parse(req.query);
    const text = f.q?.trim().toLowerCase() || null;
    const r = await q.query(`SELECT d.id, d.name, d.type, d.value, d.zone, d.ttl, d.source, d.servers,
        (SELECT count(*) FROM synecc.finding x WHERE x.customer_id = d.customer_id AND x.object_id = d.id)::int AS findings
      FROM synecc.dns_record d
      WHERE d.customer_id = $1 AND ($2::text IS NULL OR d.type = $2)
        AND ($3::text IS NULL OR d.name LIKE '%' || $3 || '%' OR d.value LIKE '%' || $3 || '%')
      ORDER BY d.name, d.type LIMIT $4`, [id, f.type ?? null, text, f.limit]);
    const total = (await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM synecc.dns_record d WHERE d.customer_id = $1 AND ($2::text IS NULL OR d.type = $2)
        AND ($3::text IS NULL OR d.name LIKE '%' || $3 || '%' OR d.value LIKE '%' || $3 || '%')`, [id, f.type ?? null, text])).rows[0]?.n ?? 0;
    return { items: r.rows, total };
  }));

  /** M05.3: address inventory, one row per IP across every platform, joined with DNS, device and findings. */
  app.get("/api/v1/customers/:id/addresses", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    if (!a.ipam) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no IPAM access for this customer");
    const f = z.object({ q: z.string().trim().toLowerCase().max(100).optional(), kind: z.string().regex(/^(ipam|fixed|host|reservation)(,(ipam|fixed|host|reservation)){0,3}$/).optional(), limit: z.coerce.number().int().min(1).max(20000).default(5000) }).parse(req.query);
    const text = f.q || null;
    const where = `customer_id = $1 AND ($2::text IS NULL OR host(ip) LIKE $2 || '%' OR lower(hostname) LIKE '%' || $2 || '%' OR mac LIKE '%' || $2 || '%')
      AND ($3::text IS NULL OR kind = ANY (string_to_array($3::text, ',')))`;
    const r = await q.query(`WITH a AS (
        SELECT ip, array_agg(DISTINCT kind) AS kinds, array_agg(DISTINCT source) AS sources, (array_agg(subnet_id))[1] AS subnet_id,
               array_remove(array_agg(DISTINCT mac), NULL) AS macs, array_remove(array_agg(DISTINCT lower(hostname)), NULL) AS hosts, array_agg(id) AS ids
          FROM synecc.ipam_address WHERE ${where} GROUP BY ip ORDER BY ip LIMIT $4),
      dn AS (SELECT d.ip, array_agg(DISTINCT d.name) FILTER (WHERE d.type IN ('A', 'AAAA')) AS names, array_agg(DISTINCT d.value) FILTER (WHERE d.type = 'PTR') AS ptr
               FROM synecc.dns_record d JOIN a ON a.ip = d.ip WHERE d.customer_id = $1 AND d.type IN ('A', 'AAAA', 'PTR') GROUP BY d.ip),
      dv AS (SELECT DISTINCT ON (v.mgmt_ip) v.mgmt_ip AS ip, v.hostname FROM synecc.device v JOIN a ON a.ip = v.mgmt_ip WHERE v.customer_id = $1),
      cm AS (SELECT c.ip, array_agg(DISTINCT c.name) AS names FROM synecc.cmdb_item c JOIN a ON a.ip = c.ip WHERE c.customer_id = $1 GROUP BY c.ip),
      fx AS (SELECT a.ip, array_agg(DISTINCT x.code) AS codes FROM a JOIN synecc.finding x ON x.customer_id = $1 AND x.object_id = ANY (a.ids) GROUP BY a.ip)
      SELECT host(a.ip) AS ip, a.kinds, a.sources, a.macs, a.hosts, dn.names, dn.ptr, dv.hostname AS device, cm.names AS cmdb, s.network::text AS subnet, st.name AS site, fx.codes
      FROM a LEFT JOIN dn ON dn.ip = a.ip LEFT JOIN dv ON dv.ip = a.ip LEFT JOIN cm ON cm.ip = a.ip LEFT JOIN fx ON fx.ip = a.ip LEFT JOIN synecc.ipam_subnet s ON s.id = a.subnet_id LEFT JOIN synecc.site st ON st.id = s.site_id
      ORDER BY a.ip`, [id, text, f.kind ?? null, f.limit]);
    const total = (await q.query<{ n: number }>(`SELECT count(DISTINCT ip)::int AS n FROM synecc.ipam_address WHERE ${where}`, [id, text, f.kind ?? null])).rows[0]?.n ?? 0;
    return { items: r.rows, total, access: a };
  }));

  /** M09.1: network devices with lifecycle, licence and findings (grant 'devices'). */
  app.get("/api/v1/customers/:id/devices", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const granted = (await q.query<{ ok: boolean }>("SELECT synecc.can_read($1, 'devices') AS ok", [id])).rows[0]?.ok;
    if (!granted) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no Devices access for this customer");
    const r = await q.query(`SELECT d.id, d.hostname, host(d.mgmt_ip) AS "mgmtIp", d.role, d.vendor, d.model, d.os, d.os_version AS "osVersion", d.serial, d.site, d.status,
        d.last_seen AS "lastSeen", d.end_of_life AS "endOfLife", d.licence_expiry AS "licenceExpiry", d.source,
        d.location, d.attributes, d.site_id AS "siteId", st.name AS "siteName",
        (SELECT count(*) FROM synecc.device_interface i WHERE i.device_id = d.id)::int AS interfaces,
        f.codes, coalesce(f.n, 0)::int AS findings, f.worst
      FROM synecc.device d
      LEFT JOIN synecc.site st ON st.id = d.site_id
      LEFT JOIN (SELECT object_id, count(*) AS n, array_agg(DISTINCT code) AS codes, min(CASE severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END) AS worst
                   FROM synecc.finding WHERE customer_id = $1 AND object_type = 'device' GROUP BY object_id) f ON f.object_id = d.id
      WHERE d.customer_id = $1 ORDER BY st.name NULLS LAST, d.hostname`, [id]);
    return { items: r.rows };
  }));

  app.get("/api/v1/customers/:id/devices/:deviceId/interfaces", req => run(req, async q => {
    const { id, deviceId } = z.object({ id: z.uuid(), deviceId: z.uuid() }).parse(req.params);
    const r = await q.query(`SELECT i.id, i.name, host(i.ip) AS ip, i.mac, i.vlan, i.status, i.description,
        (SELECT s.network::text FROM synecc.ipam_subnet s WHERE s.customer_id = i.customer_id AND s.kind = 'network' AND i.ip IS NOT NULL AND s.network >>= i.ip ORDER BY masklen(s.network) DESC LIMIT 1) AS subnet
      FROM synecc.device_interface i WHERE i.customer_id = $1 AND i.device_id = $2 ORDER BY i.name`, [id, deviceId]);
    return { items: r.rows };
  }));

  /** M12.1: executive overview of one customer. */
  app.get("/api/v1/customers/:id/dashboard", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    const one = async <T>(sql: string) => (await q.query<T>(sql, [id])).rows[0];
    const ipam = a.ipam ? await one<Record<string, number>>(`SELECT count(*) FILTER (WHERE kind = 'network')::int AS subnets, count(*) FILTER (WHERE kind = 'container')::int AS containers,
        count(*) FILTER (WHERE kind = 'network' AND family(network) = 6)::int AS v6,
        coalesce(sum(used_addresses) FILTER (WHERE kind = 'network' AND family(network) = 4), 0)::bigint AS used,
        coalesce(sum(CASE WHEN kind = 'network' AND family(network) = 4 AND masklen(network) <= 30 THEN 2 ^ (32 - masklen(network)) - 2 END), 0)::bigint AS usable
      FROM synecc.ipam_subnet WHERE customer_id = $1`) : undefined;
    const addresses = a.ipam ? await one<{ n: number }>("SELECT count(*)::int AS n FROM synecc.ipam_address WHERE customer_id = $1") : undefined;
    const dns = a.dns ? await one<Record<string, number>>(`SELECT count(*)::int AS records, (SELECT count(*)::int FROM synecc.dns_zone WHERE customer_id = $1) AS zones FROM synecc.dns_record WHERE customer_id = $1`) : undefined;
    const dhcp = a.dhcp ? await one<{ n: number }>("SELECT count(*)::int AS n FROM synecc.ddi_range WHERE customer_id = $1 AND kind = 'dhcp'") : undefined;
    const devices = await one<{ n: number; down: number }>("SELECT count(*)::int AS n, count(*) FILTER (WHERE status = 'down')::int AS down FROM synecc.device WHERE customer_id = $1");
    const findings = (await q.query(`SELECT code, severity, catalog_ref AS "catalogRef", count(*)::int AS count FROM synecc.finding WHERE customer_id = $1 GROUP BY 1, 2, 3 ORDER BY 4 DESC`, [id])).rows;
    const fullest = a.ipam ? (await q.query(`SELECT id, network::text AS network, name, used_addresses AS used, (2 ^ (32 - masklen(network)) - 2)::bigint AS usable,
        round(100.0 * used_addresses / (2 ^ (32 - masklen(network)) - 2))::int AS pct
      FROM synecc.ipam_subnet WHERE customer_id = $1 AND kind = 'network' AND family(network) = 4 AND masklen(network) <= 30 AND used_addresses IS NOT NULL
      ORDER BY used_addresses / (2 ^ (32 - masklen(network)) - 2) DESC, network LIMIT 10`, [id])).rows : [];
    const imports = (await q.query(`SELECT source, platform, finished_at AS "finishedAt", totals FROM synecc.import_run WHERE customer_id = $1 AND status = 'succeeded'
      ORDER BY finished_at DESC LIMIT 5`, [id])).rows;
    return { access: a, ipam: ipam ? { ...ipam, addresses: addresses?.n ?? 0 } : null, dns: dns ?? null, dhcp: dhcp ? { ranges: dhcp.n } : null, devices: devices && devices.n > 0 ? devices : null, findings, fullest, imports };
  }));

  app.get("/api/v1/customers/:id/zones", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const a = await access(q, id);
    if (!a.dns) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no DNS access for this customer");
    const r = await q.query(`SELECT z.id, z.fqdn, z.kind, z.view, z.signed, z.source,
        (SELECT count(*)::int FROM synecc.dns_record d WHERE d.customer_id = z.customer_id AND d.zone = z.fqdn) AS records
      FROM synecc.dns_zone z WHERE z.customer_id = $1 ORDER BY z.fqdn`, [id]);
    return { items: r.rows };
  }));

  app.get("/api/v1/customers/:id/imports", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    await access(q, id);
    const r = await q.query(`SELECT r.id, r.source, r.platform, r.status, r.mode, r.started_at AS "startedAt", r.finished_at AS "finishedAt", r.totals, r.issue_counts AS "issueCounts",
        r.counts, r.message, r.watermark, r.api_version AS "apiVersion", c.name AS connector
      FROM synecc.import_run r LEFT JOIN synecc.connector c ON c.id = r.connector_id WHERE r.customer_id = $1 ORDER BY r.started_at DESC LIMIT 200`, [id]);
    return { items: r.rows };
  }));

  /** M24.2 managed data per company (counts only, per granted module) and M24.1 table inventory (administrators). */
  app.get("/api/v1/admin/capacity", req => run(req, async q => {
    const companies = (await q.query<{ customer_id: string; code: string | null; name: string; status: string; metrics: Record<string, number | string> }>(
      "SELECT customer_id, code, name, status, metrics FROM synecc.capacity_report()")).rows;
    const admin = (await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok")).rows[0]?.ok ?? false;
    const tables = admin ? (await q.query<{ table_name: string; row_count: string | number; total_bytes: string | number; index_bytes: string | number }>(
      "SELECT table_name, row_count, total_bytes, index_bytes FROM synecc.table_inventory()")).rows
      .map(t => ({ table: t.table_name, rows: Number(t.row_count), bytes: Number(t.total_bytes), indexBytes: Number(t.index_bytes) })) : [];
    return {
      generatedAt: new Date().toISOString(),
      admin,
      companies: companies.map(c => ({ id: c.customer_id, code: c.code, name: c.name, status: c.status, metrics: c.metrics })),
      tables
    };
  }));

  /** M05.7: every endpoint inside one subnet, joined across IPAM, DHCP, DNS (and CMDB once its connector lands). */
  app.get("/api/v1/customers/:id/subnets/:subnetId/endpoints", req => run(req, async q => {
    const { id, subnetId } = subnetParams.parse(req.params);
    const a = await access(q, id);
    if (!a.ipam) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no IPAM access for this customer");
    const subnet = (await q.query<{ id: string; network: string; name: string | null }>(
      "SELECT id, network::text AS network, name FROM synecc.ipam_subnet WHERE id = $1 AND customer_id = $2", [subnetId, id])).rows[0];
    if (!subnet) throw new ApiError(404, "NOT_FOUND", "Subnet not found");

    const addresses = (await q.query<{ ip: string; kind: AddressRecord["kind"] | "fixed" | "host"; mac: string | null; hostname: string | null; source: string; state: string | null }>(
      `SELECT host(ip) AS ip, kind, mac, hostname, source, state FROM synecc.ipam_address
        WHERE customer_id = $1 AND ip << $2::inet LIMIT ${MAX_ENDPOINTS}`, [id, subnet.network])).rows;
    // DNS rows are invisible without a DNS grant (RLS); the response says so instead of reporting false findings.
    const dnsInSubnet = (await q.query<{ name: string; type: "A" | "AAAA" | "PTR"; value: string; source: string }>(
      `SELECT name, type, value, source FROM synecc.dns_record
        WHERE customer_id = $1 AND type IN ('A', 'AAAA', 'PTR') AND ip << $2::inet LIMIT ${MAX_ENDPOINTS}`, [id, subnet.network])).rows;
    const ptrTargets = [...new Set(dnsInSubnet.filter(d => d.type === "PTR").map(d => d.value))];
    const forwardForPtr = ptrTargets.length ? (await q.query<{ name: string; type: "A" | "AAAA"; value: string; source: string }>(
      `SELECT name, type, value, source FROM synecc.dns_record WHERE customer_id = $1 AND type IN ('A', 'AAAA') AND name = ANY ($2::text[])`, [id, ptrTargets])).rows : [];

    const cmdb = (await q.query<{ id: string; name: string; ip: string; ciClass: string | null; owner: string | null; status: string | null; source: string }>(
      `SELECT id, name, host(ip) AS ip, ci_class AS "ciClass", owner, status, source FROM synecc.cmdb_item WHERE customer_id = $1 AND ip << $2::inet LIMIT ${MAX_ENDPOINTS}`, [id, subnet.network])).rows;
    const result = correlate({
      cmdb: cmdb.map(c => ({ id: c.id, name: c.name, ip: c.ip, ciClass: c.ciClass ?? undefined, owner: c.owner ?? undefined, status: c.status ?? undefined, source: c.source })),
      subnets: [{ id: subnet.id, network: subnet.network }],
      addresses: addresses.map(x => ({ ip: x.ip, kind: x.kind === "reservation" ? "reservation" : "ipam", source: x.source, mac: x.mac ?? undefined, hostname: x.hostname ?? undefined, status: x.state ?? undefined })),
      dns: [...dnsInSubnet, ...forwardForPtr].map((d): DnsRecord => ({ name: d.name, type: d.type, value: d.value, source: d.source }))
    });
    const endpoints = (result.bySubnet.get(subnet.id) ?? []).map(e => ({
      ip: e.ip,
      names: e.names,
      macs: [...new Set(e.addresses.map(x => x.mac).filter(Boolean))],
      sources: [...new Set([...e.addresses.map(x => `${x.kind}:${x.source}`), ...e.forward.map(f => `dns:${f.source}`), ...e.reverse.map(r => `ptr:${r.source}`)])],
      cmdb: e.cmdb,
      findings: a.dns ? e.findings : e.findings.filter(f => f.code !== "A_WITHOUT_PTR" && f.code !== "PTR_WITHOUT_A" && f.code !== "FORWARD_REVERSE_MISMATCH")
    }));
    return { subnet, access: a, endpoints, truncated: addresses.length >= MAX_ENDPOINTS || dnsInSubnet.length >= MAX_ENDPOINTS };
  }));
}
