/** Reports API (M13.1): list, generate per company in CSV, Excel, Word or HTML, and export any grid to CSV or Excel. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Database, Queryable } from "../db.js";
import { ApiError, mapDbError } from "../governance.js";
import { buildReport, REPORTS } from "./library.js";
import { fileName, MIME, type Format, type Report } from "./model.js";
import { render } from "./render.js";

const formatSchema = z.enum(["csv", "xlsx", "docx", "html"]);
const gridExport = z.object({
  title: z.string().trim().min(1).max(120),
  format: z.enum(["csv", "xlsx"]),
  columns: z.array(z.object({ key: z.string().max(60), label: z.string().max(120), type: z.enum(["text", "number", "percent", "date"]).optional() })).min(1).max(60),
  rows: z.array(z.record(z.string(), z.union([z.string().max(4000), z.number(), z.null()]))).max(100000)
}).strict();

export function registerReports(app: FastifyInstance, db: Database): void {
  const run = <T>(req: FastifyRequest, fn: (q: Queryable) => Promise<T>): Promise<T> => {
    if (!req.identity) throw new ApiError(401, "UNAUTHENTICATED", "Sign in required");
    return db.withPerson(req.identity, q => fn(q)).catch((e: unknown) => { throw mapDbError(e) ?? e; });
  };
  const send = async (reply: import("fastify").FastifyReply, report: Report, format: Format) => {
    const body = await render(report, format);
    return reply.header("content-type", MIME[format]).header("content-disposition", `attachment; filename="${fileName(report, format)}"`)
      .header("cache-control", "no-store").header("x-content-type-options", "nosniff").send(typeof body === "string" ? body : Buffer.from(body));
  };

  app.get("/api/v1/reports", async () => ({ items: REPORTS }));

  // Heavy work: stricter limits per client than the default (M02.3).
  app.get("/api/v1/reports/:report", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, (req, reply) => run(req, async q => {
    const { report } = z.object({ report: z.string().regex(/^[a-z-]{2,40}$/) }).parse(req.params);
    const { format, customerId } = z.object({ format: formatSchema.default("html"), customerId: z.uuid().optional() }).parse(req.query);
    const r = await buildReport(q, report, customerId);
    if (!r) throw new ApiError(404, "NOT_FOUND", "Report or company not found");
    return send(reply, r, format);
  }));

  // Any list in the app can be exported: the browser sends the rows it shows (already filtered by RLS on load).
  app.post("/api/v1/export", { bodyLimit: 30 * 1024 * 1024, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, (req, reply) => run(req, async () => {
    const b = gridExport.parse(req.body);
    const report: Report = { id: b.title, title: b.title, subtitle: `${b.rows.length} rows exported from SyNECC`, generatedAt: new Date().toISOString(),
      sections: [{ kind: "table", title: b.title, columns: b.columns, rows: b.rows }] };
    return send(reply, report, b.format);
  }));
}
