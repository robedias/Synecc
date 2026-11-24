import { describe, expect, it } from "vitest";
import { divide, lengthForHosts, planSubnets, validatePlan } from "./planner.js";
import { formatPrefix, parsePrefix } from "./prefix.js";

describe("lengthForHosts", () => {
  it("returns the smallest IPv4 prefix that fits", () => {
    expect(lengthForHosts(400, 4)).toBe(23);
    expect(lengthForHosts(254, 4)).toBe(24);
    expect(lengthForHosts(255, 4)).toBe(23);
    expect(lengthForHosts(2, 4)).toBe(31);
    expect(lengthForHosts(30, 4)).toBe(27);
  });
});

describe("planSubnets (frozen state: site block with existing subnets)", () => {
  const container = parsePrefix("10.40.0.0/20");
  const used = [parsePrefix("10.40.0.0/24")];
  const requests = [
    { name: "Users", hosts: 400 },
    { name: "Voice", hosts: 200 },
    { name: "Wi-Fi corporate", hosts: 500 },
    { name: "Servers", hosts: 60 },
    { name: "Management", hosts: 30 }
  ];

  it("allocates largest first, aligned, without overlaps", () => {
    const plan = planSubnets(container, used, requests);
    const byName = Object.fromEntries(plan.allocations.map(a => [a.name, a.cidr]));
    expect(byName).toEqual({
      // Users (400) and Wi-Fi (500) both need a /23; equal sizes keep the request order.
      Users: "10.40.2.0/23",
      "Wi-Fi corporate": "10.40.4.0/23",
      Voice: "10.40.1.0/24",
      Servers: "10.40.6.0/26",
      Management: "10.40.6.64/27"
    });
    expect(plan.unallocated).toEqual([]);
    expect(validatePlan(plan.allocations.map(a => a.prefix), used)).toEqual([]);
  });

  it("does not modify its inputs", () => {
    const before = JSON.stringify(requests);
    planSubnets(container, used, requests);
    expect(JSON.stringify(requests)).toBe(before);
  });

  it("reports requests that do not fit", () => {
    const plan = planSubnets(parsePrefix("10.0.0.0/24"), [], [{ name: "Too big", hosts: 1000 }, { name: "Fits", hosts: 100 }]);
    expect(plan.allocations.map(a => a.cidr)).toEqual(["10.0.0.0/25"]);
    expect(plan.unallocated[0]?.name).toBe("Too big");
  });

  it("reports exhaustion", () => {
    const plan = planSubnets(parsePrefix("10.0.0.0/24"), [parsePrefix("10.0.0.0/25")], [{ name: "A", length: 25 }, { name: "B", length: 26 }]);
    expect(plan.allocations.map(a => a.cidr)).toEqual(["10.0.0.128/25"]);
    expect(plan.unallocated.map(u => u.name)).toEqual(["B"]);
  });
});

describe("IPv6 planning", () => {
  it("rounds to nibble boundaries and allocates per site", () => {
    const region = parsePrefix("2001:db8:100::/44");
    const plan = planSubnets(region, [parsePrefix("2001:db8:100::/48")], [{ name: "Site A", length: 48 }, { name: "Site B", length: 50 }]);
    expect(plan.allocations.map(a => `${a.name} ${a.cidr}`)).toEqual(["Site A 2001:db8:101::/48", "Site B 2001:db8:102::/48"]);
  });
});

describe("divide", () => {
  it("splits one level like the Visual Subnet Calculator", () => {
    expect(divide(parsePrefix("10.0.0.0/23")).map(formatPrefix)).toEqual(["10.0.0.0/24", "10.0.1.0/24"]);
  });
});
