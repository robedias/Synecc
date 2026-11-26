/** Connector scheduler and credentials (migration 014): due connectors load, failures keep the old snapshot, secrets stay sealed. */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "@synecc/db";
import { decryptSecret, encryptSecret, importMicrosoftIpam, type ConnectorSpec } from "@synecc/connectors";
import { runDueConnectors, type TxSql } from "./scheduler.js";

const db = new PGlite();
const key = randomBytes(32);
let cust = "", connectorId = "", admin = "";
const fixtures = new URL("../../../packages/connectors/fixtures/microsoft/", import.meta.url);
const snapshot = () => importMicrosoftIpam(readdirSync(fixtures).map(name => ({ name, text: readFileSync(new URL(name, fixtures), "utf8") })));
const transaction = <T>(fn: (q: TxSql) => Promise<T>) => db.transaction(tx => fn({ query: async (sql, params) => ({ rows: (await tx.query<never>(sql, params)).rows }) }));

beforeAll(async () => {
  await migrate(db);
  cust = (await db.query<{ id: string }>("INSERT INTO synecc.customer (name) VALUES ('Acme') RETURNING id")).rows[0]!.id;
  admin = (await db.query<{ id: string }>("INSERT INTO synecc.person (idp_subject, email, display_name, is_platform_admin) VALUES ('a', 'a@x.example', 'A', true) RETURNING id")).rows[0]!.id;
  connectorId = (await db.query<{ id: string }>("INSERT INTO synecc.connector (customer_id, name, kind, base_url, username, interval_minutes) VALUES ($1, 'Grid London', 'infoblox-wapi', 'https://gm.example.net', 'synecc-ro', 60) RETURNING id", [cust])).rows[0]!.id;
  await db.query("UPDATE synecc.connector SET secret_ciphertext = $2 WHERE id = $1", [connectorId, encryptSecret("s3cret!", key, connectorId)]);
});

afterAll(async () => { await db.close(); });

describe("secrets", () => {
  it("round-trips, and a ciphertext moved to another connector does not decrypt", () => {
    const blob = encryptSecret("pw", key, "c1");
    expect(decryptSecret(blob, key, "c1")).toBe("pw");
    expect(() => decryptSecret(blob, key, "c2")).toThrow();
    expect(() => decryptSecret(blob, randomBytes(32), "c1")).toThrow();
  });

  it("the application role cannot read the ciphertext; administrators get it only through the function", async () => {
    const asApp = (person: string, sql: string) => db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE synecc_app");
      await tx.query("SELECT set_config('synecc.person_id', $1, true)", [person]);
      return (await tx.query(sql)).rows;
    });
    await expect(asApp(admin, "SELECT secret_ciphertext FROM synecc.connector")).rejects.toThrow(/permission denied/);
    expect((await asApp(admin, "SELECT name FROM synecc.connector")).length).toBe(1);
    const audit = await db.query<{ after: Record<string, unknown> }>("SELECT after FROM synecc.audit_event WHERE entity = 'connector' ORDER BY id DESC LIMIT 1");
    expect(audit.rows[0]?.after).not.toHaveProperty("secret_ciphertext");
    expect(audit.rows[0]?.after.secret_changed).toBe(true);
  });
});

describe("runDueConnectors", () => {
  it("runs a due connector with the decrypted secret and loads its snapshot", async () => {
    const seen: ConnectorSpec[] = [];
    const n = await runDueConnectors({ transaction, key, run: async spec => { seen.push(spec); return snapshot(); } });
    expect(n).toBe(1);
    expect(seen[0]).toMatchObject({ kind: "infoblox-wapi", baseUrl: "https://gm.example.net", username: "synecc-ro", secret: "s3cret!" });
    const c = (await db.query<{ last_status: string; last_message: string; due: boolean }>("SELECT last_status, last_message, next_run_at > now() AS due FROM synecc.connector")).rows[0];
    expect(c).toMatchObject({ last_status: "succeeded", due: true });
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.ipam_subnet WHERE source = 'infoblox-nios:grid-london'")).rows[0]?.n).toBe(3);
    expect(await runDueConnectors({ transaction, key, run: async () => snapshot() })).toBe(0); // not due again
  });

  it("a failing run records the error and keeps the previous snapshot", async () => {
    await db.query("UPDATE synecc.connector SET next_run_at = now() - interval '1 minute'");
    await runDueConnectors({ transaction, key, run: async () => { throw new Error("HTTP 401 from https://gm.example.net/wapi"); } });
    const c = (await db.query<{ last_status: string; last_message: string }>("SELECT last_status, last_message FROM synecc.connector")).rows[0];
    expect(c).toEqual({ last_status: "failed", last_message: "HTTP 401 from https://gm.example.net/wapi" });
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM synecc.ipam_subnet WHERE source = 'infoblox-nios:grid-london'")).rows[0]?.n).toBe(3);
  });

  it("Universal DDI runs incrementally from the last watermark, and fully again after a week", async () => {
    const uddi = (await db.query<{ id: string }>("INSERT INTO synecc.connector (customer_id, name, kind, interval_minutes) VALUES ($1, 'Cloud', 'infoblox-uddi', 60) RETURNING id", [cust])).rows[0]!.id;
    await db.query("UPDATE synecc.connector SET enabled = (id = $1), next_run_at = now() - interval '1 minute'", [uddi]);
    const seen: ConnectorSpec[] = [];
    // A clean fetch (the fixture's broken row would make the run partial, and only a complete full run allows incremental ones).
    const clean = () => { const r = snapshot(); return { ...r, issues: r.issues.filter(i => i.severity !== "error") }; };
    const run = async (spec: ConnectorSpec) => { seen.push(spec); return { ...clean(), mode: spec.since ? "incremental" as const : "full" as const, watermark: "2026-11-25T10:00:00.000Z" }; };
    await runDueConnectors({ transaction, key, run });
    expect(seen[0]?.since).toBeUndefined();
    await db.query("UPDATE synecc.connector SET next_run_at = now() - interval '1 minute' WHERE id = $1", [uddi]);
    await runDueConnectors({ transaction, key, run });
    expect(seen[1]?.since).toBe("2026-11-25T10:00:00.000Z");
    expect((await db.query<{ last_message: string }>("SELECT last_message FROM synecc.connector WHERE id = $1", [uddi])).rows[0]!.last_message).toMatch(/^Incremental run/);
    await db.query("UPDATE synecc.import_run SET started_at = now() - interval '8 days' WHERE connector_id = $1", [uddi]);
    await db.query("UPDATE synecc.connector SET next_run_at = now() - interval '1 minute' WHERE id = $1", [uddi]);
    await runDueConnectors({ transaction, key, run });
    expect(seen[2]?.since).toBeUndefined();
  });
});
