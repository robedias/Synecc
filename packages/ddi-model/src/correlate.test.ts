/** State-freeze tests for network-to-endpoint correlation (M05.7). */
import { describe, expect, it } from "vitest";
import { correlate, ptrToAddress } from "./correlate.js";
import { formatAddress } from "./prefix.js";

const subnets = [
  { id: "net-10", network: "10.0.0.0/8" },
  { id: "net-users", network: "10.40.2.0/23" },
  { id: "net-servers", network: "10.40.6.0/26" },
  { id: "net-v6", network: "2001:db8:101::/48" }
];

describe("ptrToAddress", () => {
  it("reads IPv4 and IPv6 reverse names", () => {
    const v4 = ptrToAddress("10.6.40.10.in-addr.arpa.");
    expect(v4 && formatAddress(v4.value, v4.family)).toBe("10.40.6.10");
    const v6 = ptrToAddress("1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.1.0.1.0.8.b.d.0.1.0.0.2.ip6.arpa");
    expect(v6 && formatAddress(v6.value, v6.family)).toBe("2001:db8:101::1");
    expect(ptrToAddress("www.example.com")).toBeUndefined();
  });
});

describe("correlate", () => {
  const result = correlate({
    subnets,
    addresses: [
      { ip: "10.40.6.10", kind: "ipam", source: "Infoblox", hostname: "app01.corp.example" },
      { ip: "10.40.2.55", kind: "lease", source: "Microsoft DHCP", mac: "00:11:22:33:44:55", hostname: "LAPTOP-77" },
      { ip: "not-an-ip", kind: "ipam", source: "Infoblox" }
    ],
    dns: [
      { name: "app01.corp.example.", type: "A", value: "10.40.6.10", source: "Infoblox" },
      { name: "10.6.40.10.in-addr.arpa", type: "PTR", value: "app01.corp.example.", source: "Infoblox" },
      { name: "web.corp.example", type: "A", value: "10.40.6.11", source: "Infoblox" },
      { name: "11.6.40.10.in-addr.arpa", type: "PTR", value: "old-web.corp.example", source: "Infoblox" },
      { name: "ghost.corp.example", type: "A", value: "192.0.2.9", source: "Microsoft DNS" },
      { name: "v6host.corp.example", type: "AAAA", value: "2001:db8:101::1", source: "Infoblox" },
      { name: "bad.corp.example", type: "A", value: "2001:db8::1", source: "Infoblox" }
    ],
    cmdb: [
      { id: "CI001", name: "APP01", ip: "10.40.6.10", source: "ServiceNow" },
      { id: "CI002", name: "printer-3f", ip: "10.40.2.55", source: "ServiceNow" }
    ]
  });
  const at = (ip: string) => result.endpoints.find(e => e.ip === ip);
  const codes = (ip: string) => at(ip)?.findings.map(f => f.code) ?? [];

  it("places each address in its most specific subnet", () => {
    expect(at("10.40.6.10")?.subnetId).toBe("net-servers");
    expect(at("10.40.2.55")?.subnetId).toBe("net-users");
    expect(at("2001:db8:101::1")?.subnetId).toBe("net-v6");
    expect(at("192.0.2.9")?.subnetId).toBeUndefined();
  });

  it("joins IPAM, DNS and CMDB for a consistent endpoint with no findings", () => {
    const e = at("10.40.6.10");
    expect([e?.addresses.length, e?.forward.length, e?.reverse.length, e?.cmdb.length]).toEqual([1, 1, 1, 1]);
    expect(e?.names).toEqual(["app01.corp.example"]);
    expect(codes("10.40.6.10")).toEqual([]);
  });

  it("flags forward/reverse problems", () => {
    expect(codes("10.40.6.11")).toEqual(["PTR_WITHOUT_A", "NOT_IN_IPAM"]);
    expect(codes("2001:db8:101::1")).toEqual(["A_WITHOUT_PTR", "NOT_IN_IPAM"]);
    expect(codes("192.0.2.9")).toEqual(["A_WITHOUT_PTR", "OUTSIDE_SUBNETS"]);
  });

  it("flags a CMDB item whose name disagrees with DNS only when DNS has a name", () => {
    expect(codes("10.40.2.55")).toEqual(["NOT_IN_IPAM"]);
  });

  it("groups endpoints by subnet, sorted by address", () => {
    expect(result.bySubnet.get("net-servers")?.map(e => e.ip)).toEqual(["10.40.6.10", "10.40.6.11"]);
  });

  it("never drops input silently", () => {
    expect(result.rejected.map(r => r.value)).toEqual(["not-an-ip", "bad.corp.example 2001:db8::1"]);
  });

  it("reports a forward/reverse mismatch", () => {
    const r = correlate({ subnets, dns: [
      { name: "a.example", type: "A", value: "10.40.6.20", source: "x" },
      { name: "b.example", type: "A", value: "10.40.6.21", source: "x" },
      { name: "20.6.40.10.in-addr.arpa", type: "PTR", value: "b.example", source: "x" }
    ] });
    expect(r.endpoints.find(e => e.ip === "10.40.6.20")?.findings.map(f => f.code)).toEqual(["FORWARD_REVERSE_MISMATCH", "NOT_IN_IPAM"]);
  });

  it("indexes 20 000 addresses over 2 000 subnets quickly", () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ id: `s${i}`, network: `10.${(i >> 8) & 255}.${i & 255}.0/24` }));
    const addrs = Array.from({ length: 20000 }, (_, i) => ({ ip: `10.${(i >> 8) % 8}.${i & 255}.${i % 250 + 1}`, kind: "ipam" as const, source: "x" }));
    const t = performance.now();
    const r = correlate({ subnets: many, addresses: addrs });
    expect(r.endpoints.length).toBeGreaterThan(1000);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
