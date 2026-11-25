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
    const r = await q.query(`SELECT s.id, s.network::text AS network, s.kind, s.name, s.view, s.vlan, s.comment, s.source, s.attributes
      FROM synecc.ipam_subnet s WHERE s.customer_id = $1 ORDER BY s.network`, [id]);
    return { items: r.rows };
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
    const r = await q.query(`SELECT id, source, platform, status, started_at AS "startedAt", finished_at AS "finishedAt", totals, issue_counts AS "issueCounts"
      FROM synecc.import_run WHERE customer_id = $1 ORDER BY started_at DESC LIMIT 50`, [id]);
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

    const result = correlate({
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
