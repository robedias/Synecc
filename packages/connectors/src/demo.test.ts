/** The demo generator must be deterministic and every injected correlation issue must be detected exactly. */
import { describe, expect, it } from "vitest";
import { correlate } from "@synecc/ddi-model";
import { DEMO_COMPANIES, demoCompanySnapshots } from "./demo.js";

const company = DEMO_COMPANIES[4]!; // Tailspin Toys, 50 sites
const sources = demoCompanySnapshots(company, { seed: 11 });
const injected = Object.fromEntries((sources[0]!.result.issues).map(i => [i.code.replace("SCENARIO_", ""), i.count ?? 0]));

describe("demo dataset", () => {
  it("is deterministic", () => {
    const again = demoCompanySnapshots(company, { seed: 11 });
    expect(again.map(s => s.result.snapshot.records.length)).toEqual(sources.map(s => s.result.snapshot.records.length));
    expect(JSON.stringify(again[1]!.result.snapshot.addresses.slice(0, 50))).toBe(JSON.stringify(sources[1]!.result.snapshot.addresses.slice(0, 50)));
  });

  it("produces a large, two-platform dataset with every scenario present", () => {
    const [ib, ms] = sources.map(s => s.result.snapshot);
    expect(ib!.subnets.length + ms!.subnets.length).toBeGreaterThan(600);
    expect(ib!.addresses.length + ms!.addresses.length).toBeGreaterThan(20000);
    expect(ib!.records.length + ms!.records.length).toBeGreaterThan(15000);
    expect(Object.keys(injected).sort()).toEqual(expect.arrayContaining(["A_WITHOUT_PTR", "DUPLICATE_SUBNET_ACROSS_PLATFORMS", "FORWARD_REVERSE_MISMATCH", "NOT_IN_IPAM", "OUTSIDE_SUBNETS", "PTR_WITHOUT_A", "SUBNET_FULL", "SUBNET_UNUSED", "ZONE_EMPTY"]));
  });

  it("every injected correlation issue is found by the correlation engine", () => {
    const all = sources.map(s => s.result.snapshot);
    const c = correlate({
      subnets: all.flatMap((s, si) => s.subnets.filter(n => n.kind === "network").map((n, i) => ({ id: `${si}-${i}`, network: n.network }))),
      addresses: all.flatMap(s => s.addresses.map(a => ({ ip: a.ip, kind: a.kind === "reservation" ? "reservation" as const : "ipam" as const, source: s.platform }))),
      dns: all.flatMap(s => s.records.filter(r => r.type === "A" || r.type === "AAAA" || r.type === "PTR").map(r => ({ name: r.name, type: r.type as "A" | "AAAA" | "PTR", value: r.value, source: s.platform })))
    });
    const found: Record<string, number> = {};
    for (const e of c.endpoints) for (const f of e.findings) found[f.code] = (found[f.code] ?? 0) + 1;
    const aaaa = all.reduce((n, s) => n + s.records.filter(r => r.type === "AAAA").length, 0);
    expect(c.rejected).toEqual([]);
    expect(found.OUTSIDE_SUBNETS).toBe(injected.OUTSIDE_SUBNETS);
    expect(found.PTR_WITHOUT_A).toBe(injected.PTR_WITHOUT_A);
    expect(found.FORWARD_REVERSE_MISMATCH).toBe(injected.FORWARD_REVERSE_MISMATCH);
    expect(found.NOT_IN_IPAM).toBe(injected.NOT_IN_IPAM);
    // Missing PTR also covers the stale records and IPv6 hosts (no ip6.arpa zone in the demo).
    expect(found.A_WITHOUT_PTR).toBe(injected.A_WITHOUT_PTR! + injected.OUTSIDE_SUBNETS! + aaaa);
  });
});
