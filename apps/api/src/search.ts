/**
 * Global search (catalogue M01.3): one query across every company and module the person may read. The query is
 * classified (IP address, prefix, MAC address or text) and each kind searches only where it can match, through
 * row-level security, so results never include a company or module that is not granted.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";

export type QueryKind = "ip" | "cidr" | "mac" | "text";
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6 = /^[0-9a-f:]+$/i;

/** Classifies a search query; MAC addresses are normalised to aa:bb:cc:dd:ee:ff. */
export function classify(raw: string): { kind: QueryKind; value: string } {
  const q = raw.trim();
  // aa:bb:cc:dd:ee:ff, aa-bb-cc-dd-ee-ff, aabb.ccdd.eeff (Cisco) or aabbccddeeff.
  if (/^[0-9a-f]{2}([-:][0-9a-f]{2}){5}$|^[0-9a-f]{4}(\.[0-9a-f]{4}){2}$|^[0-9a-f]{12}$/i.test(q)) {
    return { kind: "mac", value: q.toLowerCase().replace(/[-.:]/g, "").match(/../g)!.join(":") };
  }
  const [addr, len] = q.split("/");
  const isIp = (a: string | undefined) => !!a && (IPV4.test(a) || (a.includes(":") && IPV6.test(a) && a.split(":").length >= 3));
  if (len !== undefined && isIp(addr) && /^\d{1,3}$/.test(len) && Number(len) <= (addr!.includes(":") ? 128 : 32)) return { kind: "cidr", value: q };
  if (len === undefined && isIp(q)) return { kind: "ip", value: q };
  return { kind: "text", value: q.toLowerCase() };
}

export interface Hit { type: string; customerId: string; customer: string; id: string; label: string; detail: string | null; screen: string }

const LIMIT = 8;

export function registerSearch(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };

  app.get("/api/v1/search", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, req => run(req, async q => {
    const f = z.object({ q: z.string().trim().min(2).max(100), customerId: z.uuid().optional() }).parse(req.query);
    const { kind, value } = classify(f.q);
    const cust = f.customerId ?? null;
    const hits: Hit[] = [];
    const add = async (sql: string, params: unknown[]) => { hits.push(...(await q.query<Hit>(sql, params)).rows); };
    const C = `JOIN synecc.customer c ON c.id = x.customer_id`;
    const scope = (n: number) => `($${n}::uuid IS NULL OR x.customer_id = $${n}::uuid)`;

    if (kind === "ip") {
      await add(`SELECT 'Subnet' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.network::text AS label, x.name AS detail, 'subnets' AS screen
        FROM (SELECT DISTINCT ON (s.customer_id) s.* FROM synecc.ipam_subnet s WHERE s.kind = 'network' AND s.network >>= $1::inet ORDER BY s.customer_id, masklen(s.network) DESC) x ${C}
        WHERE ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'IP address' AS type, x.customer_id AS "customerId", c.name AS customer, host(x.ip) AS id, host(x.ip) AS label,
          concat_ws(' · ', x.kind, x.hostname, x.mac) AS detail, 'addresses' AS screen
        FROM synecc.ipam_address x ${C} WHERE x.ip = $1::inet AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'DNS record' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.name AS label, x.type || ' ' || x.value AS detail, 'records' AS screen
        FROM synecc.dns_record x ${C} WHERE x.ip = $1::inet AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'Device' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.hostname AS label, concat_ws(' · ', x.role, x.model) AS detail, 'devices' AS screen
        FROM synecc.device x ${C} WHERE x.mgmt_ip = $1::inet AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'DHCP lease' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, host(x.ip) AS label, concat_ws(' · ', x.state, x.hostname, x.mac) AS detail, 'leases' AS screen
        FROM synecc.dhcp_lease x ${C} WHERE x.ip = $1::inet AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'CMDB item' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.name AS label, x.ci_class AS detail, 'cmdb' AS screen
        FROM synecc.cmdb_item x ${C} WHERE x.ip = $1::inet AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
    } else if (kind === "cidr") {
      await add(`SELECT 'Subnet' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.network::text AS label,
          concat_ws(' · ', x.kind, x.name, CASE WHEN x.network = $1::cidr THEN 'exact' WHEN x.network >> $1::cidr THEN 'contains it' ELSE 'inside it' END) AS detail, 'subnets' AS screen
        FROM synecc.ipam_subnet x ${C} WHERE (x.network >>= $1::cidr OR x.network << $1::cidr) AND ${scope(2)}
        ORDER BY (x.network = $1::cidr) DESC, masklen(x.network) LIMIT ${LIMIT * 3}`, [value, cust]);
    } else if (kind === "mac") {
      await add(`SELECT 'IP address' AS type, x.customer_id AS "customerId", c.name AS customer, host(x.ip) AS id, host(x.ip) AS label, concat_ws(' · ', x.kind, x.hostname) AS detail, 'addresses' AS screen
        FROM synecc.ipam_address x ${C} WHERE x.mac = $1 AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'DHCP lease' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, host(x.ip) AS label, concat_ws(' · ', x.state, x.hostname) AS detail, 'leases' AS screen
        FROM synecc.dhcp_lease x ${C} WHERE x.mac = $1 AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'Interface' AS type, x.customer_id AS "customerId", c.name AS customer, d.id::text, d.hostname || ' ' || x.name AS label, concat_ws(' · ', host(x.ip), 'VLAN ' || x.vlan) AS detail, 'devices' AS screen
        FROM synecc.device_interface x JOIN synecc.device d ON d.id = x.device_id ${C} WHERE x.mac = $1 AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
      await add(`SELECT 'CMDB item' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.name AS label, host(x.ip) AS detail, 'cmdb' AS screen
        FROM synecc.cmdb_item x ${C} WHERE x.mac = $1 AND ${scope(2)} LIMIT ${LIMIT}`, [value, cust]);
    } else {
      const like = `%${value.replace(/[\\%_]/g, m => `\\${m}`)}%`;
      await add(`SELECT 'Site' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.name AS label, concat_ws(' › ', x.region, x.country, x.city) AS detail, 'sites' AS screen
        FROM synecc.site x ${C} WHERE (lower(x.name) LIKE $1 OR lower(coalesce(x.city, '')) LIKE $1 OR lower(coalesce(x.address, '')) LIKE $1) AND ${scope(2)} ORDER BY x.name LIMIT ${LIMIT}`, [like, cust]);
      await add(`SELECT 'Subnet' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.network::text AS label, x.name AS detail, 'subnets' AS screen
        FROM synecc.ipam_subnet x ${C} WHERE lower(coalesce(x.name, '')) LIKE $1 AND ${scope(2)} ORDER BY x.network LIMIT ${LIMIT}`, [like, cust]);
      await add(`SELECT 'Device' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.hostname AS label, concat_ws(' · ', host(x.mgmt_ip), x.model) AS detail, 'devices' AS screen
        FROM synecc.device x ${C} WHERE (lower(x.hostname) LIKE $1 OR lower(coalesce(x.serial, '')) LIKE $1) AND ${scope(2)} ORDER BY x.hostname LIMIT ${LIMIT}`, [like, cust]);
      await add(`SELECT 'DNS zone' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.fqdn AS label, x.kind AS detail, 'zones' AS screen
        FROM synecc.dns_zone x ${C} WHERE x.fqdn LIKE $1 AND ${scope(2)} ORDER BY length(x.fqdn) LIMIT ${LIMIT}`, [like, cust]);
      await add(`SELECT 'DNS record' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.name AS label, x.type || ' ' || left(x.value, 80) AS detail, 'records' AS screen
        FROM synecc.dns_record x ${C} WHERE x.name LIKE $1 AND ${scope(2)} ORDER BY length(x.name), x.name LIMIT ${LIMIT}`, [like, cust]);
      await add(`SELECT 'IP address' AS type, x.customer_id AS "customerId", c.name AS customer, host(x.ip) AS id, host(x.ip) AS label, concat_ws(' · ', x.kind, x.hostname) AS detail, 'addresses' AS screen
        FROM synecc.ipam_address x ${C} WHERE lower(coalesce(x.hostname, '')) LIKE $1 AND ${scope(2)} ORDER BY x.ip LIMIT ${LIMIT}`, [like, cust]);
      await add(`SELECT 'CMDB item' AS type, x.customer_id AS "customerId", c.name AS customer, x.id::text, x.name AS label, concat_ws(' · ', host(x.ip), x.ci_class) AS detail, 'cmdb' AS screen
        FROM synecc.cmdb_item x ${C} WHERE lower(x.name) LIKE $1 AND ${scope(2)} ORDER BY x.name LIMIT ${LIMIT}`, [like, cust]);
    }
    return { query: f.q, kind, items: hits };
  }));
}
