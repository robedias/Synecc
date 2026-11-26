/**
 * Sites and DHCP API (catalogue M09.2, M05.8, M06.2, M06.3, M06.5): the location tree of a customer, one site with
 * everything correlated to it, DHCP leases and options, and the attribute names that carry location.
 * Read-only towards the platforms. Every list goes through row-level security per customer AND module, so a person
 * with only IPAM access sees a site's networks and VLANs but not its leases, options or devices.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";

const customerParams = z.object({ id: z.uuid() });
const siteParams = z.object({ id: z.uuid(), siteId: z.union([z.uuid(), z.literal("none")]) });
const LEVELS = ["region", "country", "state", "city", "site", "building", "address"] as const;
const attributeBody = z.object({
  customerId: z.uuid().nullable().optional(),
  attribute: z.string().trim().min(1).max(100).regex(/^[\p{L}\p{N} _.:/-]+$/u, "Letters, digits, spaces and _ . : / - only"),
  level: z.enum(LEVELS),
  priority: z.coerce.number().int().min(0).max(1000).default(100)
}).strict();
const LIST_LIMIT = 5000;

export interface Grants { ipam: boolean; dhcp: boolean; dns: boolean; devices: boolean }

export async function grantsFor(q: Queryable, customerId: string): Promise<Grants> {
  const seen = await q.query("SELECT 1 FROM synecc.customer WHERE id = $1", [customerId]);
  if (!seen.rows.length) throw new ApiError(404, "NOT_FOUND", "Customer not found");
  const r = await q.query<Grants>(`SELECT synecc.can_read($1, 'ipam') AS ipam, synecc.can_read($1, 'dhcp') AS dhcp,
    synecc.can_read($1, 'dns') AS dns, synecc.can_read($1, 'devices') AS devices`, [customerId]);
  return r.rows[0] ?? { ipam: false, dhcp: false, dns: false, devices: false };
}

/** Sites of a customer with counts of what each contains (counts only include granted modules, by RLS). */
export async function listSites(q: Queryable, customerId: string) {
  return (await q.query(`SELECT t.id, t.name, t.region, t.country, t.state, t.city, t.address, t.buildings, t.sources, t.conflicts,
      coalesce(sn.networks, 0)::int AS networks, coalesce(sn.v4, 0)::int AS "networksV4", coalesce(sn.used, 0)::bigint AS used, coalesce(sn.usable, 0)::bigint AS usable,
      coalesce(vl.n, 0)::int AS vlans, coalesce(rg.n, 0)::int AS ranges, coalesce(ls.n, 0)::int AS leases, coalesce(dv.n, 0)::int AS devices,
      coalesce(dv.down, 0)::int AS "devicesDown", coalesce(fi.n, 0)::int AS findings, coalesce(fi.critical, 0)::int AS critical
    FROM synecc.site t
    LEFT JOIN (SELECT site_id, count(*) FILTER (WHERE kind = 'network') AS networks, count(*) FILTER (WHERE kind = 'network' AND family(network) = 4) AS v4,
                      sum(used_addresses) FILTER (WHERE kind = 'network' AND family(network) = 4) AS used,
                      sum(CASE WHEN kind = 'network' AND family(network) = 4 AND masklen(network) <= 30 THEN 2 ^ (32 - masklen(network)) - 2 END) AS usable
                 FROM synecc.ipam_subnet WHERE customer_id = $1 GROUP BY site_id) sn ON sn.site_id = t.id
    LEFT JOIN (SELECT site_id, count(*) AS n FROM synecc.vlan WHERE customer_id = $1 GROUP BY site_id) vl ON vl.site_id = t.id
    LEFT JOIN (SELECT site_id, count(*) AS n FROM synecc.ddi_range WHERE customer_id = $1 AND kind = 'dhcp' GROUP BY site_id) rg ON rg.site_id = t.id
    LEFT JOIN (SELECT site_id, count(*) AS n FROM synecc.dhcp_lease WHERE customer_id = $1 AND state = 'active' GROUP BY site_id) ls ON ls.site_id = t.id
    LEFT JOIN (SELECT site_id, count(*) AS n, count(*) FILTER (WHERE status = 'down') AS down FROM synecc.device WHERE customer_id = $1 GROUP BY site_id) dv ON dv.site_id = t.id
    LEFT JOIN (SELECT o.site_id, count(*) AS n, count(*) FILTER (WHERE f.severity = 'critical') AS critical
                 FROM synecc.finding f
                 JOIN (SELECT id, site_id FROM synecc.ipam_subnet WHERE customer_id = $1 UNION ALL SELECT id, site_id FROM synecc.device WHERE customer_id = $1
                       UNION ALL SELECT id, site_id FROM synecc.ddi_range WHERE customer_id = $1 UNION ALL SELECT id, site_id FROM synecc.dhcp_option WHERE customer_id = $1
                       UNION ALL SELECT id, site_id FROM synecc.dhcp_lease WHERE customer_id = $1 UNION ALL SELECT id, id FROM synecc.site WHERE customer_id = $1) o ON o.id = f.object_id
                WHERE f.customer_id = $1 GROUP BY o.site_id) fi ON fi.site_id = t.id
    WHERE t.customer_id = $1
    ORDER BY t.region NULLS LAST, t.country NULLS LAST, t.state NULLS LAST, t.city NULLS LAST, t.name`, [customerId])).rows;
}

export function registerSites(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };
  const needAny = (g: Grants) => { if (!g.ipam && !g.dhcp && !g.devices) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no IPAM, DHCP or Devices access for this customer"); };

  /** M09.2: every site with its location and counts, plus what has no site, for the tree. */
  app.get("/api/v1/customers/:id/sites", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const g = await grantsFor(q, id);
    needAny(g);
    const items = await listSites(q, id);
    const unassigned = (await q.query<Record<string, number>>(`SELECT
        (SELECT count(*)::int FROM synecc.ipam_subnet WHERE customer_id = $1 AND kind = 'network' AND site_id IS NULL) AS networks,
        (SELECT count(*)::int FROM synecc.device WHERE customer_id = $1 AND site_id IS NULL) AS devices,
        (SELECT count(*)::int FROM synecc.ddi_range WHERE customer_id = $1 AND kind = 'dhcp' AND site_id IS NULL) AS ranges`, [id])).rows[0];
    return { access: g, items, unassigned };
  }));

  /** One site (or "none" = objects without a site) with everything correlated to it. */
  app.get("/api/v1/customers/:id/sites/:siteId", req => run(req, async q => {
    const { id, siteId } = siteParams.parse(req.params);
    const g = await grantsFor(q, id);
    needAny(g);
    const none = siteId === "none";
    const site = none ? { id: "none", name: "No site", region: null, country: null, state: null, city: null, address: null, buildings: [], sources: [], conflicts: {} }
      : (await q.query(`SELECT id, name, region, country, state, city, address, buildings, sources, conflicts, refreshed_at AS "refreshedAt"
          FROM synecc.site WHERE id = $1 AND customer_id = $2`, [siteId, id])).rows[0];
    if (!site) throw new ApiError(404, "NOT_FOUND", "Site not found");
    const where = none ? "x.site_id IS NULL" : "x.site_id = $2";
    const p = none ? [id] : [id, siteId];
    const list = async (sql: string) => (await q.query(sql.replaceAll("$W", where), p)).rows;
    const networks = await list(`SELECT x.id, x.network::text AS network, x.kind, x.name, x.vlan, x.source, x.location->>'building' AS building, x.attributes,
        x.used_addresses AS used, CASE WHEN family(x.network) = 4 AND masklen(x.network) <= 30 THEN (2 ^ (32 - masklen(x.network)) - 2)::bigint END AS usable,
        (SELECT count(*)::int FROM synecc.finding f WHERE f.customer_id = x.customer_id AND f.object_id = x.id) AS findings
      FROM synecc.ipam_subnet x WHERE x.customer_id = $1 AND $W ORDER BY x.kind DESC, x.network LIMIT ${LIST_LIMIT}`);
    const vlans = none ? [] : await list(`SELECT x.id, x.vlan_id AS "vlanId", x.name, x.subnets, x.interfaces, x.devices FROM synecc.vlan x
      WHERE x.customer_id = $1 AND $W ORDER BY CASE WHEN x.vlan_id ~ '^[0-9]+$' THEN x.vlan_id::int END, x.vlan_id`);
    const ranges = await list(`SELECT x.id, x.kind, host(x.start_ip) AS "start", host(x.end_ip) AS "end", x.name, x.servers, x.source, (x.end_ip - x.start_ip + 1)::bigint AS size,
        (SELECT count(*)::int FROM synecc.dhcp_lease l WHERE l.range_id = x.id AND l.state = 'active') AS "activeLeases"
      FROM synecc.ddi_range x WHERE x.customer_id = $1 AND $W ORDER BY x.start_ip LIMIT ${LIST_LIMIT}`);
    const options = await list(`SELECT x.id, x.level, x.target, x.server, x.vendor_class AS "vendorClass", x.user_class AS "userClass", x.code, x.name, x.value, x.source
      FROM synecc.dhcp_option x WHERE x.customer_id = $1 AND $W ORDER BY x.target, x.code LIMIT ${LIST_LIMIT}`);
    const reserved = await list(`SELECT a.id, host(a.ip) AS ip, a.kind, a.mac, a.hostname, a.source
      FROM synecc.ipam_address a JOIN synecc.ipam_subnet x ON x.id = a.subnet_id
      WHERE a.customer_id = $1 AND x.customer_id = $1 AND $W AND a.kind IN ('fixed', 'reservation') ORDER BY a.ip LIMIT ${LIST_LIMIT}`);
    const leases = await list(`SELECT x.id, host(x.ip) AS ip, x.mac, x.hostname, x.state, x.starts, x.ends, x.server, x.source
      FROM synecc.dhcp_lease x WHERE x.customer_id = $1 AND $W ORDER BY x.ip LIMIT ${LIST_LIMIT}`);
    const devices = await list(`SELECT x.id, x.hostname, host(x.mgmt_ip) AS "mgmtIp", x.role, x.vendor, x.model, x.status, x.site AS "declaredSite", x.location->>'building' AS building,
        (SELECT count(*)::int FROM synecc.device_interface i WHERE i.device_id = x.id) AS interfaces
      FROM synecc.device x WHERE x.customer_id = $1 AND $W ORDER BY x.role, x.hostname LIMIT ${LIST_LIMIT}`);
    const interfaces = await list(`SELECT i.id, x.hostname AS device, i.name, host(i.ip) AS ip, i.mac, i.vlan, i.status, i.description
      FROM synecc.device_interface i JOIN synecc.device x ON x.id = i.device_id
      WHERE x.customer_id = $1 AND $W ORDER BY x.hostname, i.name LIMIT ${LIST_LIMIT}`);
    const findings = await list(`SELECT f.id, f.code, f.severity, f.object_type AS "objectType", f.subject, f.detail FROM synecc.finding f
      JOIN (SELECT id, site_id FROM synecc.ipam_subnet WHERE customer_id = $1 UNION ALL SELECT id, site_id FROM synecc.device WHERE customer_id = $1
            UNION ALL SELECT id, site_id FROM synecc.ddi_range WHERE customer_id = $1 UNION ALL SELECT id, site_id FROM synecc.dhcp_option WHERE customer_id = $1
            UNION ALL SELECT id, site_id FROM synecc.dhcp_lease WHERE customer_id = $1 UNION ALL SELECT id, id FROM synecc.site WHERE customer_id = $1) x ON x.id = f.object_id
      WHERE f.customer_id = $1 AND $W ORDER BY CASE f.severity WHEN 'critical' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END, f.code, f.subject LIMIT ${LIST_LIMIT}`);
    return { access: g, site, networks, vlans, ranges, options, reserved, leases, devices, interfaces, findings, limit: LIST_LIMIT };
  }));

  /** M06.5: DHCP leases, searched on the server. */
  app.get("/api/v1/customers/:id/dhcp/leases", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const g = await grantsFor(q, id);
    if (!g.dhcp) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no DHCP access for this customer");
    const f = z.object({ q: z.string().trim().toLowerCase().max(100).optional(), state: z.enum(["active", "expired", "free", "backup", "declined", "abandoned", "reserved", "unknown"]).optional(),
      limit: z.coerce.number().int().min(1).max(20000).default(5000) }).parse(req.query);
    const text = f.q || null;
    const where = `l.customer_id = $1 AND ($2::text IS NULL OR host(l.ip) LIKE $2 || '%' OR lower(l.hostname) LIKE '%' || $2 || '%' OR l.mac LIKE '%' || $2 || '%')
      AND ($3::text IS NULL OR l.state = $3)`;
    const items = (await q.query(`SELECT l.id, host(l.ip) AS ip, l.mac, l.client_id AS "clientId", l.hostname, l.state, l.starts, l.ends, l.server, l.source,
        s.network::text AS subnet, t.name AS site, r.name AS range,
        (SELECT array_agg(DISTINCT f.code) FROM synecc.finding f WHERE f.customer_id = l.customer_id AND f.object_id = l.id) AS codes
      FROM synecc.dhcp_lease l LEFT JOIN synecc.ipam_subnet s ON s.id = l.subnet_id LEFT JOIN synecc.site t ON t.id = l.site_id LEFT JOIN synecc.ddi_range r ON r.id = l.range_id
      WHERE ${where} ORDER BY l.ip LIMIT $4`, [id, text, f.state ?? null, f.limit])).rows;
    const total = (await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM synecc.dhcp_lease l WHERE ${where}`, [id, text, f.state ?? null])).rows[0]?.n ?? 0;
    return { items, total };
  }));

  /** M06.3: DHCP options at every level with the subnet and site they apply to. */
  app.get("/api/v1/customers/:id/dhcp/options", req => run(req, async q => {
    const { id } = customerParams.parse(req.params);
    const g = await grantsFor(q, id);
    if (!g.dhcp) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no DHCP access for this customer");
    const items = (await q.query(`SELECT o.id, o.level, o.target, o.server, o.vendor_class AS "vendorClass", o.user_class AS "userClass", o.code, o.name, o.value, o.source,
        s.network::text AS subnet, t.name AS site,
        (SELECT array_agg(DISTINCT f.code) FROM synecc.finding f WHERE f.customer_id = o.customer_id AND f.object_id = o.id) AS codes
      FROM synecc.dhcp_option o LEFT JOIN synecc.ipam_subnet s ON s.id = o.subnet_id LEFT JOIN synecc.site t ON t.id = o.site_id
      WHERE o.customer_id = $1 ORDER BY CASE o.level WHEN 'server' THEN 1 WHEN 'class' THEN 2 WHEN 'network' THEN 3 WHEN 'range' THEN 4 ELSE 5 END, o.network, o.ip, o.code LIMIT 20000`, [id])).rows;
    return { items };
  }));

  /* ---------- Location attribute names (defaults and per customer; administrators change them) ---------- */
  app.get("/api/v1/location-attributes", req => run(req, async q => {
    const items = (await q.query(`SELECT a.id, a.customer_id AS "customerId", c.name AS "customerName", a.attribute, a.level, a.priority
      FROM synecc.location_attribute a LEFT JOIN synecc.customer c ON c.id = a.customer_id
      ORDER BY c.name NULLS FIRST, array_position(ARRAY['region','country','state','city','site','building','address'], a.level), a.priority, a.attribute`)).rows;
    return { items, levels: LEVELS };
  }));
  const requireAdmin = async (q: Queryable) => {
    if (!(await q.query<{ ok: boolean }>("SELECT synecc.is_platform_admin() AS ok")).rows[0]?.ok) throw new ApiError(403, "FORBIDDEN", "Only platform administrators can change attribute names");
  };
  const ATTR_SELECT = `SELECT a.id, a.customer_id AS "customerId", c.name AS "customerName", a.attribute, a.level, a.priority
    FROM synecc.location_attribute a LEFT JOIN synecc.customer c ON c.id = a.customer_id WHERE a.id = $1`;
  app.post("/api/v1/location-attributes", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const b = attributeBody.parse(req.body);
    const rid = (await q.query<{ id: string }>("INSERT INTO synecc.location_attribute (customer_id, attribute, level, priority) VALUES ($1, $2, $3, $4) RETURNING id",
      [b.customerId ?? null, b.attribute, b.level, b.priority])).rows[0]!.id;
    return reply.status(201).send((await q.query(ATTR_SELECT, [rid])).rows[0]);
  }));
  app.put("/api/v1/location-attributes/:id", req => run(req, async q => {
    await requireAdmin(q);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const b = attributeBody.parse(req.body);
    const r = await q.query("UPDATE synecc.location_attribute SET customer_id = $2, attribute = $3, level = $4, priority = $5 WHERE id = $1 RETURNING id", [id, b.customerId ?? null, b.attribute, b.level, b.priority]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Record not found");
    return (await q.query(ATTR_SELECT, [id])).rows[0];
  }));
  app.delete("/api/v1/location-attributes/:id", (req, reply) => run(req, async q => {
    await requireAdmin(q);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const r = await q.query("DELETE FROM synecc.location_attribute WHERE id = $1 RETURNING id", [id]);
    if (!r.rows.length) throw new ApiError(404, "NOT_FOUND", "Record not found");
    return reply.status(204).send();
  }));
}
