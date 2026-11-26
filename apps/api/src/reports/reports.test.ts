/** Reports (M13.1): every format renders correctly and safely, and reports follow the caller's access. */
import { readdirSync, readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { PGlite } from "@electric-sql/pglite";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { importMicrosoftIpam } from "@synecc/connectors";
import { loadSnapshot } from "@synecc/worker";
import { buildApp } from "../app.js";
import { oidcVerifier } from "../auth.js";
import { enterPersonScope, type Database, type Queryable } from "../db.js";
import { toCsv, toDocx, toHtml, toXlsx } from "./render.js";
import type { Report } from "./model.js";

const sample: Report = {
  id: "test", title: "Test <report>", subtitle: "Sample", customer: "Acme", generatedAt: "2026-11-25T10:00:00.000Z",
  sections: [
    { kind: "figures", title: "Key figures", items: [{ label: "Subnets", value: 3 }] },
    { kind: "table", title: "Rows", columns: [{ key: "name", label: "Name" }, { key: "pct", label: "Use", type: "percent" }],
      rows: [{ name: "=HYPERLINK(\"http://evil\")", pct: 50 }, { name: "A, \"quoted\"", pct: 7 }] }
  ]
};

describe("renderers", () => {
  it("CSV quotes values and neutralises formulas", () => {
    expect(toCsv(sample)).toBe('﻿Name,Use\r\n"\'=HYPERLINK(""http://evil"")",50\r\n"A, ""quoted""",7\r\n');
  });

  it("Excel is a valid workbook with a summary sheet, one sheet per table, text kept as text", () => {
    const files = unzipSync(toXlsx(sample));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]));
    expect(strFromU8(files["xl/workbook.xml"]!)).toContain('<sheet name="Summary"');
    const sheet = strFromU8(files["xl/worksheets/sheet2.xml"]!);
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;http://evil&quot;)</t>');
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain('<c r="B2" s="2"><v>0.5</v></c>'); // percent stored as a number with a % format
  });

  it("Word has the title and the table", async () => {
    const files = unzipSync(await toDocx(sample));
    const doc = strFromU8(files["word/document.xml"]!);
    expect(doc).toContain("Test &lt;report&gt;");
    expect(doc).toContain("A, &quot;quoted&quot;");
  });

  it("HTML escapes everything", () => {
    const html = toHtml(sample);
    expect(html).toContain("<title>Test &lt;report&gt;</title>");
    expect(html).not.toContain("<report>");
    expect(html).toContain("50%");
  });
});

describe("reports API", () => {
  const ISSUER = "http://keycloak.test/realms/synecc";
  const pg = new PGlite();
  let app: FastifyInstance;
  let sign: (sub: string) => Promise<string>;
  let acme = "", globex = "";
  const database: Database = {
    withPerson: (identity, fn) => pg.transaction(async tx => {
      const q: Queryable = { query: async (sql, params) => { const r = await tx.query<never>(sql, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length }; } };
      return fn(q, await enterPersonScope(q, identity));
    }),
    close: () => pg.close()
  };

  beforeAll(async () => {
    await migrate(pg);
    acme = (await pg.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id")).rows[0]!.id;
    globex = (await pg.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Globex') RETURNING id")).rows[0]!.id;
    const p = (await pg.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name) VALUES ('kc-eng', 'eng@x.example', 'Engineer') RETURNING id")).rows[0]!.id;
    await pg.query("INSERT INTO synecc.access_grant (customer_id, subject_person_id, role, modules) VALUES ($1, $2, 'viewer', '{ipam,dns,dhcp,devices,alerts}')", [acme, p]);
    const dir = new URL("../../../../packages/connectors/fixtures/microsoft/", import.meta.url);
    const result = importMicrosoftIpam(readdirSync(dir).map(name => ({ name, text: readFileSync(new URL(name, dir), "utf8") })));
    await pg.transaction(tx => loadSnapshot(tx, { customerId: acme, source: "microsoft-ipam:acme", result }));
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" };
    sign = sub => new SignJWT({ email: `${sub}@x.example`, email_verified: true }).setProtectedHeader({ alg: "RS256", kid: "k" })
      .setIssuer(ISSUER).setAudience("synecc-api").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
    app = await buildApp({ verifyToken: oidcVerifier({ issuer: ISSUER, audience: "synecc-api", keys: createLocalJWKSet({ keys: [jwk] }) }), db: database, rateLimitPerMinute: 10000 });
  });
  afterAll(async () => { await app.close(); await pg.close(); });

  const get = async (url: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${await sign("kc-eng")}` } });

  it("lists the report library", async () => {
    expect((await get("/api/v1/reports")).json().items.map((r: { id: string }) => r.id)).toEqual(["executive", "sites", "dhcp", "subnets", "findings", "devices", "dns-zones", "alerts", "capacity"]);
  });

  it("generates every format for a granted company", async () => {
    for (const [format, type] of [["csv", "text/csv"], ["xlsx", "spreadsheetml"], ["docx", "wordprocessingml"], ["html", "text/html"]] as const) {
      const r = await get(`/api/v1/reports/subnets?customerId=${acme}&format=${format}`);
      expect(r.statusCode).toBe(200);
      expect(r.headers["content-type"]).toContain(type);
      expect(r.headers["content-disposition"]).toMatch(new RegExp(`attachment; filename="synecc-subnets-acme-\\d{4}-\\d{2}-\\d{2}\\.${format}"`));
    }
    expect((await get(`/api/v1/reports/subnets?customerId=${acme}&format=csv`)).body).toContain("10.20.24.0/23");
    expect((await get(`/api/v1/reports/executive?customerId=${acme}&format=html`)).body).toContain("Key figures");
  });

  it("refuses a company the person cannot see, and unknown reports", async () => {
    expect((await get(`/api/v1/reports/subnets?customerId=${globex}&format=csv`)).statusCode).toBe(404);
    expect((await get(`/api/v1/reports/nope?customerId=${acme}`)).statusCode).toBe(404);
    expect((await get(`/api/v1/reports/subnets?customerId=${acme}&format=pdf`)).statusCode).toBe(400);
  });

  it("exports grid rows to Excel", async () => {
    const r = await app.inject({ method: "POST", url: "/api/v1/export", headers: { authorization: `Bearer ${await sign("kc-eng")}` },
      payload: { title: "Subnets", format: "xlsx", columns: [{ key: "a", label: "A" }], rows: [{ a: "x" }, { a: 2 }] } });
    expect(r.statusCode).toBe(200);
    expect(Object.keys(unzipSync(new Uint8Array(r.rawPayload)))).toContain("xl/worksheets/sheet2.xml");
  });
});
