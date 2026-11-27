/**
 * Loads the full synthetic demo (Dev only): companies, Systal teams, people, team members, access grants with
 * realistic edge cases (expired, future, ending soon, disabled people, never signed in), and two platform
 * snapshots per company with injected network issues (see @synecc/connectors demo.ts).
 */
import { DEMO_COMPANIES, demoCompanySnapshots } from "@synecc/connectors";
import { loadSnapshot, type Sql } from "./load.js";

const TEAMS = [
  ["DDI Operations", "Runs DNS, DHCP and IPAM for managed customers", "active"],
  ["Network Architecture", "Designs sites, addressing plans and segmentation", "active"],
  ["Service Desk L2", "Second-line support and change follow-up", "active"],
  ["Security Operations", "Log and threat monitoring", "active"],
  ["NOC Europe", "24x7 monitoring, Europe", "active"],
  ["NOC Americas", "24x7 monitoring, Americas", "active"],
  ["NOC APAC", "24x7 monitoring, Asia-Pacific", "active"],
  ["Cloud Networking", "Cloud DNS and hybrid connectivity", "active"],
  ["Migration Factory", "Platform migrations (Microsoft to Infoblox)", "active"],
  ["Legacy Support", "Former team, kept for audit", "inactive"]
] as const;
const FIRST = ["Ana", "James", "Priya", "Tom", "Lucia", "Marek", "Sofia", "Daniel", "Hana", "Omar", "Elena", "Kofi", "Mei", "Rafael", "Ingrid", "Arjun", "Chloe", "Diego", "Fatima", "Goran", "Isabel", "Jonas", "Keiko", "Liam"];
const LAST = ["Ribeiro", "Okafor", "Nair", "Weiss", "Moreno", "Novak", "Rossi", "Smith", "Sato", "Haddad", "Petrova", "Mensah", "Chen", "Costa", "Berg", "Iyer", "Dubois", "Lopez"];
const ZONES = ["Etc/GMT", "Europe/London", "Europe/Lisbon", "America/Sao_Paulo", "America/New_York", "Asia/Singapore", "Asia/Kolkata", "Australia/Sydney"];

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export interface DemoSeedSummary { customers: number; teams: number; people: number; grants: number; rows: number; seconds: number }

export async function seedDemo(db: Sql, opts: { scale?: number; seed?: number; log?: (m: string) => void } = {}): Promise<DemoSeedSummary> {
  const started = performance.now();
  const r = rng(opts.seed ?? 2026);
  const log = opts.log ?? (() => undefined);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

  // Teams
  for (const [name, description, status] of TEAMS) {
    await db.query(`INSERT INTO synecc.team (name, description, status) SELECT $1, $2, $3
      WHERE NOT EXISTS (SELECT 1 FROM synecc.team WHERE owner_customer_id IS NULL AND lower(name) = lower($1))`, [name, description, status]);
  }
  const teams = (await db.query<{ id: string; name: string }>("SELECT id, name FROM synecc.team WHERE owner_customer_id IS NULL")).rows;
  const teamId = (n: string) => teams.find(t => t.name === n)?.id ?? null;

  // Customers
  for (const c of DEMO_COMPANIES) {
    await db.query(`INSERT INTO synecc.customer (code, name, status, platforms, owner_team_id) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (name) DO UPDATE SET code = EXCLUDED.code, platforms = EXCLUDED.platforms`,
      [c.code, c.name, c.code === "PRSW" ? "onboarding" : "active", c.platforms, teamId(pick(TEAMS.slice(0, 9))[0])]);
  }
  const customers = (await db.query<{ id: string; code: string }>("SELECT id, code FROM synecc.customer WHERE code = ANY ($1::text[])", [DEMO_COMPANIES.map(c => c.code)])).rows;

  // People: Systal staff and customer staff. Demo subjects are random and never match a real Keycloak user.
  const people: { email: string; name: string; customer: string | null; admin: boolean; status: string; signedIn: boolean; zone: string }[] = [];
  for (let i = 0; i < 160; i++) {
    const f = FIRST[i % FIRST.length]!, l = LAST[Math.floor(i / FIRST.length) % LAST.length]!;
    people.push({ email: `${f}.${l}${i >= FIRST.length * LAST.length ? i : ""}@systal.example`.toLowerCase(), name: `${f} ${l}`, customer: null, admin: i < 3, status: r() < 0.05 ? "disabled" : "active", signedIn: r() < 0.75, zone: pick(ZONES) });
  }
  for (const c of customers) for (let i = 0; i < 6; i++) {
    const f = pick(FIRST), l = pick(LAST);
    people.push({ email: `${f}.${l}.${i}@${c.code.toLowerCase()}.example`.toLowerCase(), name: `${f} ${l}`, customer: c.id, admin: false, status: r() < 0.05 ? "disabled" : "active", signedIn: r() < 0.6, zone: pick(ZONES) });
  }
  await db.query(`INSERT INTO synecc.person (idp_subject, email, display_name, home_customer_id, is_platform_admin, status, time_zone)
    SELECT CASE WHEN x.signed_in THEN 'demo:' || gen_random_uuid() ELSE 'pending:' || x.email END, x.email, x.name, x.customer, x.admin, x.status, x.zone
      FROM jsonb_to_recordset($1::jsonb) AS x(email text, name text, customer uuid, admin boolean, status text, signed_in boolean, zone text)
    ON CONFLICT (email) DO NOTHING`, [JSON.stringify(people.map(p => ({ ...p, signed_in: p.signedIn })))]);
  const persons = (await db.query<{ id: string; email: string; home_customer_id: string | null }>("SELECT id, email, home_customer_id FROM synecc.person")).rows;
  const systal = persons.filter(p => !p.home_customer_id && p.email.endsWith("@systal.example"));

  // Team members: each Systal person in 1-2 teams.
  const members: { team: string; person: string }[] = [];
  for (const p of systal) {
    const t1 = pick(teams), t2 = pick(teams);
    members.push({ team: t1.id, person: p.id });
    if (r() < 0.4 && t2.id !== t1.id) members.push({ team: t2.id, person: p.id });
  }
  await db.query(`INSERT INTO synecc.team_member (team_id, person_id) SELECT x.team, x.person FROM jsonb_to_recordset($1::jsonb) AS x(team uuid, person uuid) ON CONFLICT DO NOTHING`, [JSON.stringify(members)]);

  // Grants: teams per customer, direct person grants, customer staff, with expired / future / ending-soon cases.
  await db.query("DELETE FROM synecc.access_grant WHERE customer_id = ANY ($1::uuid[])", [customers.map(c => c.id)]);
  const grants: { customer: string; team: string | null; person: string | null; role: string; modules: string; from: string; to: string | null }[] = [];
  const day = (d: number) => new Date(Date.now() + d * 86400000).toISOString();
  for (const c of customers) {
    for (const t of teams.slice(0, 9)) if (r() < 0.55) grants.push({ customer: c.id, team: t.id, person: null, role: pick(["viewer", "operator", "operator", "auditor"]), modules: pick(["dns,dhcp,ipam", "dns,dhcp,ipam,devices,planning", "ipam,planning", "dns", "security,logs,alerts"]), from: day(-200), to: null });
    for (let i = 0; i < 4; i++) {
      const kind = r();
      grants.push({ customer: c.id, team: null, person: pick(systal).id, role: "viewer", modules: "dns,dhcp,ipam", from: kind < 0.25 ? day(-90) : kind < 0.4 ? day(10) : day(-30), to: kind < 0.25 ? day(-5) : kind < 0.55 ? day(12) : null });
    }
    for (const p of persons.filter(x => x.home_customer_id === c.id)) grants.push({ customer: c.id, team: null, person: p.id, role: r() < 0.3 ? "customer_admin" : "viewer", modules: "dns,dhcp,ipam,devices,reports", from: day(-60), to: null });
  }
  // The Dev administrator (if registered) sees every demo customer, so every screen can be tested.
  const dev = persons.find(p => p.email === "dev.admin@systal.example");
  if (dev) for (const c of customers) grants.push({ customer: c.id, team: null, person: dev.id, role: "operator", modules: "dns,dhcp,ipam,devices,audit,planning,reports,alerts,security,logs,tickets", from: day(-1), to: null });
  await db.query(`INSERT INTO synecc.access_grant (customer_id, subject_team_id, subject_person_id, role, modules, valid_from, valid_to)
    SELECT x.customer, x.team, x.person, x.role::synecc.grant_role, string_to_array(x.modules, ',')::synecc.module[], x."from"::timestamptz, x."to"::timestamptz
      FROM jsonb_to_recordset($1::jsonb) AS x(customer uuid, team uuid, person uuid, role text, modules text, "from" text, "to" text)`, [JSON.stringify(grants)]);
  log(`Governance: ${customers.length} customers, ${teams.length} teams, ${persons.length} people, ${grants.length} grants`);

  // Inventory: two platforms per company. Earlier small synthetic loads of these customers are replaced.
  for (const t of ["ipam_subnet", "ddi_range", "ipam_address", "dns_record", "dns_zone", "import_run"]) {
    await db.query(`DELETE FROM synecc.${t} WHERE customer_id = ANY ($1::uuid[]) AND source NOT LIKE '%-demo'`, [customers.map(c => c.id)]);
  }
  let rows = 0;
  for (const c of DEMO_COMPANIES) {
    const id = customers.find(x => x.code === c.code)!.id;
    const sources = demoCompanySnapshots(c, { scale: opts.scale ?? 1, seed: opts.seed });
    for (const [i, s] of sources.entries()) {
      const sum = await loadSnapshot(db, { customerId: id, source: s.source, result: s.result, skipDerived: i < sources.length - 1 });
      const n = sum.subnets + sum.ranges + sum.addresses + sum.records + sum.zones + sum.devices + sum.options + sum.leases;
      rows += n;
      log(`${c.code} ${s.source}: ${n.toLocaleString("en-GB")} rows`);
    }
  }
  // Utilisation history (synthetic, Dev only): 13 weekly points of steady growth per subnet, so trends and the
  // capacity forecast (M11.3, M12.3) have something to work on from the first day.
  await backfillUtilisation(db, customers.map(c => c.id));
  log("Utilisation history: 13 weeks back-filled");
  return { customers: customers.length, teams: teams.length, people: persons.length, grants: grants.length, rows, seconds: Math.round((performance.now() - started) / 1000) };
}

/** Synthetic weekly utilisation history: each subnet grew linearly by 0 to 34% of today's use over 13 weeks. */
export async function backfillUtilisation(db: Sql, customerIds: readonly string[]): Promise<void> {
  await db.query(`INSERT INTO synecc.utilisation_snapshot (customer_id, day, object_type, object_id, label, used, size)
    SELECT s.customer_id, current_date - w * 7, 'subnet', s.id, s.network::text,
           greatest(0, round(s.used_addresses * (1 - ((abs(hashtext(s.id::text)) % 35) / 100.0) * w / 13.0)))::bigint, (2 ^ (32 - masklen(s.network)) - 2)::bigint
      FROM synecc.ipam_subnet s CROSS JOIN generate_series(1, 13) AS w
     WHERE s.customer_id = ANY ($1::uuid[]) AND s.kind = 'network' AND family(s.network) = 4 AND masklen(s.network) BETWEEN 8 AND 30 AND s.used_addresses IS NOT NULL
    ON CONFLICT DO NOTHING`, [customerIds]);
  await db.query(`INSERT INTO synecc.utilisation_snapshot (customer_id, day, object_type, object_id, label, used, size)
    SELECT u.customer_id, u.day, 'site', t.id, t.name, sum(u.used)::bigint, sum(u.size)::bigint
      FROM synecc.utilisation_snapshot u JOIN synecc.ipam_subnet s ON s.id = u.object_id JOIN synecc.site t ON t.id = s.site_id
     WHERE u.customer_id = ANY ($1::uuid[]) AND u.object_type = 'subnet' AND u.day < current_date
     GROUP BY u.customer_id, u.day, t.id, t.name
    ON CONFLICT DO NOTHING`, [customerIds]);
  await db.query(`INSERT INTO synecc.utilisation_snapshot (customer_id, day, object_type, object_id, label, used, size)
    SELECT u.customer_id, u.day, 'customer', u.customer_id, NULL, sum(u.used)::bigint, sum(u.size)::bigint
      FROM synecc.utilisation_snapshot u WHERE u.customer_id = ANY ($1::uuid[]) AND u.object_type = 'subnet' AND u.day < current_date
     GROUP BY u.customer_id, u.day
    ON CONFLICT DO NOTHING`, [customerIds]);
}