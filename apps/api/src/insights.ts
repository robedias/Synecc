/**
 * Cross-company insights (catalogue M12.2) and capacity forecast (M11.3, M12.3). Everything is computed through
 * the caller's row-level security: a company or module that is not granted shows no numbers.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "./db.js";
import { ApiError, mapDbError } from "./governance.js";
import { grantsFor } from "./sites.js";

export function registerInsights(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };

  app.get("/api/v1/insights", req => run(req, async q => {
    const items = (await q.query(`SELECT c.id, c.name, c.code, c.util_warn AS "utilWarn", c.util_crit AS "utilCrit",
        synecc.can_read(c.id, 'ipam') AS ipam, synecc.can_read(c.id, 'dhcp') AS dhcp, synecc.can_read(c.id, 'dns') AS dns, synecc.can_read(c.id, 'devices') AS devices,
        (SELECT count(*)::int FROM synecc.site t WHERE t.customer_id = c.id) AS sites,
        (SELECT count(*)::int FROM synecc.ipam_subnet s WHERE s.customer_id = c.id AND s.kind = 'network') AS subnets,
        (SELECT coalesce(sum(s.used_addresses), 0)::bigint FROM synecc.ipam_subnet s WHERE s.customer_id = c.id AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30) AS used,
        (SELECT coalesce(sum(2 ^ (32 - masklen(s.network)) - 2), 0)::bigint FROM synecc.ipam_subnet s WHERE s.customer_id = c.id AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30) AS usable,
        (SELECT count(*)::int FROM synecc.ipam_subnet s WHERE s.customer_id = c.id AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30
           AND s.used_addresses >= c.util_crit / 100.0 * (2 ^ (32 - masklen(s.network)) - 2)) AS "subnetsFull",
        (SELECT count(*)::int FROM synecc.finding f WHERE f.customer_id = c.id AND f.status <> 'accepted_risk' AND f.severity = 'critical') AS critical,
        (SELECT count(*)::int FROM synecc.finding f WHERE f.customer_id = c.id AND f.status <> 'accepted_risk' AND f.severity = 'warning') AS warnings,
        (SELECT count(*)::int FROM synecc.alert a WHERE a.customer_id = c.id AND a.status = 'open') AS "openAlerts",
        (SELECT count(*)::int FROM synecc.device d WHERE d.customer_id = c.id) AS "deviceCount",
        (SELECT count(*)::int FROM synecc.device d WHERE d.customer_id = c.id AND d.status = 'down') AS "devicesDown",
        (SELECT count(*)::int FROM synecc.dhcp_lease l WHERE l.customer_id = c.id AND l.state = 'active') AS leases,
        (SELECT max(i.finished_at) FROM synecc.import_run i WHERE i.customer_id = c.id AND i.status IN ('succeeded', 'partial')) AS "lastImport",
        (SELECT f.days_to_full FROM synecc.capacity_forecast(c.id, 90) f WHERE f.object_type = 'customer') AS "daysToFull",
        (SELECT f.slope_per_day FROM synecc.capacity_forecast(c.id, 90) f WHERE f.object_type = 'customer') AS "growthPerDay"
      FROM synecc.customer c ORDER BY c.name`)).rows;
    return { items };
  }));

  app.get("/api/v1/customers/:id/forecast", req => run(req, async q => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const g = await grantsFor(q, id);
    if (!g.ipam) throw new ApiError(403, "MODULE_NOT_GRANTED", "You have no IPAM access for this customer");
    const f = z.object({ days: z.coerce.number().int().min(14).max(730).default(90) }).parse(req.query);
    const rows = (await q.query<{ object_type: string; object_id: string; label: string | null; used: string; size: string; points: number; slope_per_day: string | null; days_to_warn: number | null; days_to_full: number | null }>(
      "SELECT * FROM synecc.capacity_forecast($1, $2)", [id, f.days])).rows;
    const map = (r: (typeof rows)[number]) => ({ id: r.object_id, label: r.label, used: Number(r.used), size: Number(r.size), points: r.points,
      growthPerDay: r.slope_per_day === null ? null : Number(r.slope_per_day), daysToWarn: r.days_to_warn, daysToFull: r.days_to_full });
    const soonest = (t: string, n: number) => rows.filter(r => r.object_type === t).map(map)
      .sort((a, b) => (a.daysToFull ?? 1e9) - (b.daysToFull ?? 1e9) || (b.growthPerDay ?? 0) - (a.growthPerDay ?? 0)).slice(0, n);
    const thresholds = (await q.query<{ warn: number; crit: number }>("SELECT util_warn AS warn, util_crit AS crit FROM synecc.customer WHERE id = $1", [id])).rows[0];
    return { thresholds, customer: rows.filter(r => r.object_type === "customer").map(map)[0] ?? null, sites: soonest("site", 200), subnets: soonest("subnet", 500), days: f.days };
  }));
}
