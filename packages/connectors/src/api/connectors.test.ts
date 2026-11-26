/**
 * Live connectors against mock platform APIs (no real platform is contacted): paging, mapping into the snapshot,
 * read-only enforcement, retries, credential errors, and the Microsoft collector script using only Get-* cmdlets.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchWapi, testWapi } from "./infoblox-wapi.js";
import { fetchUddi } from "./infoblox-uddi.js";
import { fetchServiceNow, importCmdbCsv } from "../cmdb.js";
import { ConnectorHttpError, ReadOnlyHttp } from "./http.js";

type Handler = (url: URL, init: RequestInit) => { status?: number; body?: unknown; headers?: Record<string, string> };
const mockFetch = (handler: Handler, calls: { method: string; url: URL; auth?: string }[]) =>
  (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ method: init.method ?? "GET", url, auth: (init.headers as Record<string, string>)?.authorization });
    const r = handler(url, init);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json", ...r.headers } });
  }) as typeof fetch;
const noSleep = { sleep: async () => undefined };

describe("ReadOnlyHttp", () => {
  it("refuses plain http except for localhost", () => {
    expect(() => new ReadOnlyHttp({ baseUrl: "http://gm.example.net" })).toThrow(/https/);
    expect(() => new ReadOnlyHttp({ baseUrl: "http://127.0.0.1:8080" })).not.toThrow();
  });

  it("retries 429 using Retry-After, then succeeds", async () => {
    const calls: { method: string; url: URL }[] = [];
    let n = 0; const waits: number[] = [];
    const http = new ReadOnlyHttp({ baseUrl: "https://api.example.net", fetchImpl: mockFetch(() => (++n < 3 ? { status: 429, headers: { "retry-after": "2" } } : { body: { ok: true } }), calls), sleep: async ms => { waits.push(ms); } });
    expect(await http.getJson("x")).toEqual({ ok: true });
    expect(waits).toEqual([2000, 2000]);
  });

  it("explains authentication failures without leaking secrets in the URL", async () => {
    const http = new ReadOnlyHttp({ baseUrl: "https://api.example.net", fetchImpl: mockFetch(() => ({ status: 401 }), []), ...noSleep });
    const err = await http.getJson("x", { token: "secret" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConnectorHttpError);
    expect((err as Error).message).toMatch(/401.*credentials/);
    expect((err as Error).message).not.toContain("secret");
  });
});

describe("Infoblox NIOS WAPI connector", () => {
  const pages: Record<string, unknown[][]> = {
    network: [[{ network: "10.40.2.0/23", network_view: "default", comment: "Users", extattrs: { Site: { value: "London" } },
      options: [{ name: "routers", num: 3, value: "10.40.2.1", use_option: true }, { name: "domain-name", num: 15, value: "corp.example", use_option: false }] }], [{ network: "10.40.6.0/26", network_view: "default", comment: "Servers" }]],
    lease: [[{ address: "10.40.2.77", binding_state: "ACTIVE", hardware: "AA:BB:CC:00:11:22", client_hostname: "laptop-7", starts: 1764000000, ends: 1764086400, served_by: "10.0.0.5" }]],
    networkcontainer: [[{ network: "10.40.0.0/16", network_view: "default" }]],
    range: [[{ start_addr: "10.40.2.50", end_addr: "10.40.3.250", name: "Users pool", member: { name: "ib-dhcp-01.example.net" } }]],
    fixedaddress: [[{ ipv4addr: "10.40.6.20", mac: "00:0B:85:17:78:70", name: "printer-3f" }]],
    "record:host": [[{ name: "app01.corp.example", ipv4addrs: [{ ipv4addr: "10.40.6.10" }], view: "default" }]],
    "record:a": [[{ _ref: "record:a/ZG5z:web.corp.example/default", name: "web.corp.example", ipv4addr: "10.40.6.11", view: "default", ttl: 3600, creation_time: 1700000000, last_queried: 1760000000 }]],
    "record:srv": [[{ name: "_ldap._tcp.corp.example", target: "dc1.corp.example", port: 389, priority: 0, weight: 100, view: "default" }]],
    zone_forward: [[{ fqdn: "partner.example", view: "default", forward_to: [{ name: "ns1.partner.example", address: "192.0.2.53" }] }]],
    dhcpfailover: [[{ name: "fo1", primary: "ib-dhcp-01.example.net", secondary: "ib-dhcp-02.example.net", primary_state: "NORMAL", secondary_state: "PARTNER_DOWN" }]],
    "record:ptr": [[{ name: "10.6.40.10.in-addr.arpa", ptrdname: "app01.corp.example", view: "default" }]],
    zone_auth: [[{ fqdn: "corp.example", zone_format: "FORWARD", view: "default" }]]
  };
  const calls: { method: string; url: URL; auth?: string }[] = [];
  const fetchImpl = mockFetch(url => {
    if (url.pathname.endsWith("/grid")) return { body: [{ _ref: "grid/x", name: "Example Grid" }] };
    const object = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const p = pages[object] ?? [[]];
    const pageId = url.searchParams.get("_page_id");
    const i = pageId ? Number(pageId.split(":")[1]) : 0;
    return { body: { result: p[i] ?? [], ...(i + 1 < p.length ? { next_page_id: `${object}:${i + 1}` } : {}) } };
  }, calls);
  const cfg = { host: "https://gm.example.net", username: "synecc-ro", password: "pw", pageSize: 1, http: { fetchImpl, ...noSleep } };

  it("tests the connection with one read", async () => {
    expect(await testWapi(cfg)).toBe("Connected to grid Example Grid");
  });

  it("pages through every object type and maps them", async () => {
    calls.length = 0;
    const r = await fetchWapi(cfg);
    expect(r.snapshot.subnets.map(s => `${s.kind}:${s.network}`)).toEqual(["container:10.40.0.0/16", "network:10.40.2.0/23", "network:10.40.6.0/26"]);
    expect(r.snapshot.subnets[1]?.attributes).toEqual({ Site: "London" });
    expect(r.snapshot.ranges[0]).toMatchObject({ start: "10.40.2.50", end: "10.40.3.250", servers: ["ib-dhcp-01.example.net"] });
    expect(r.snapshot.addresses.map(a => `${a.kind}:${a.ip}`)).toEqual(["fixed:10.40.6.20", "host:10.40.6.10"]);
    expect(r.snapshot.records.map(x => `${x.type} ${x.name} ${x.value}`)).toEqual(["A app01.corp.example 10.40.6.10", "A web.corp.example 10.40.6.11", "PTR 10.6.40.10.in-addr.arpa app01.corp.example", "SRV _ldap._tcp.corp.example 0 100 389 dc1.corp.example"]);
    expect(r.snapshot.records[1]).toMatchObject({ sourceKey: "record:a/ZG5z:web.corp.example/default", sourceCreatedAt: "2023-11-14T22:13:20.000Z", lastQueried: "2025-10-09T08:53:20.000Z" });
    expect(r.snapshot.zones.map(z => `${z.kind}:${z.fqdn}`)).toEqual(["authoritative:corp.example", "forward:partner.example"]);
    expect(r.snapshot.servers?.map(v => `${v.name}:${v.failover?.state}`)).toEqual(["ib-dhcp-01.example.net:normal", "ib-dhcp-02.example.net:partner-down"]);
    expect(r.stats.network).toEqual({ read: 2, imported: 2, merged: 0, skipped: 0 });
    expect(r.snapshot.options).toEqual([expect.objectContaining({ level: "network", network: "10.40.2.0/23", code: 3, name: "routers", value: "10.40.2.1" })]);
    expect(r.snapshot.leases?.[0]).toMatchObject({ ip: "10.40.2.77", mac: "aa:bb:cc:00:11:22", state: "active", hostname: "laptop-7", starts: "2025-11-24T16:00:00.000Z" });
    expect(calls.some(c => c.url.searchParams.get("_page_id") === "network:1")).toBe(true);
  });

  it("only ever sends GET with basic authentication", () => {
    expect(new Set(calls.map(c => c.method))).toEqual(new Set(["GET"]));
    expect(calls.every(c => c.auth === `Basic ${Buffer.from("synecc-ro:pw").toString("base64")}`)).toBe(true);
  });
});

describe("Infoblox Universal DDI connector", () => {
  const data: Record<string, unknown[]> = {
    ip_space: [{ id: "ipam/ip_space/1", name: "default" }],
    view: [{ id: "dns/view/1", name: "default" }],
    address_block: [{ address: "10.50.0.0", cidr: 16, name: "Campus", space: "ipam/ip_space/1" }],
    option_code: [{ id: "dhcp/option_code/r", code: 3, name: "routers" }],
    subnet: [{ address: "10.50.1.0", cidr: 24, name: "Users", space: "ipam/ip_space/1", tags: { VLAN: "110" }, dhcp_options: [{ type: "option", option_code: "dhcp/option_code/r", option_value: "10.50.1.1" }] }, { address: "10.50.2.0", cidr: 24, name: "Voice", space: "ipam/ip_space/1" }, { address: "10.50.3.0", cidr: 24, name: "Wi-Fi", space: "ipam/ip_space/1" }],
    range: [{ start: "10.50.1.100", end: "10.50.1.200", name: "Users pool", space: "ipam/ip_space/1" }],
    address: [{ address: "10.50.1.10", hwaddr: "aa:bb:cc:dd:ee:ff", names: [{ name: "pc-10.corp.example" }], usage: ["DHCP RESERVED"], space: "ipam/ip_space/1" }],
    auth_zone: [{ fqdn: "corp.example.", view: "dns/view/1" }],
    record: [{ absolute_name_spec: "pc-10.corp.example.", type: "A", rdata: { address: "10.50.1.10" }, view: "dns/view/1", ttl: 300 }, { absolute_name_spec: "10.1.50.10.in-addr.arpa.", type: "PTR", rdata: { dname: "pc-10.corp.example." }, view: "dns/view/1" }]
  };
  const calls: { method: string; url: URL; auth?: string }[] = [];
  const fetchImpl = mockFetch(url => {
    const kind = url.pathname.split("/").pop() ?? "";
    const limit = Number(url.searchParams.get("_limit")); const offset = Number(url.searchParams.get("_offset") ?? 0);
    return { body: { results: (data[kind] ?? []).slice(offset, offset + limit) } };
  }, calls);

  it("pages with _limit/_offset, resolves spaces and views, and maps every object", async () => {
    const r = await fetchUddi({ apiKey: "key-123", pageSize: 2, http: { fetchImpl, ...noSleep } });
    expect(r.snapshot.subnets.map(s => `${s.kind}:${s.network}:${s.view}:${s.vlan ?? ""}`)).toEqual(["container:10.50.0.0/16:default:", "network:10.50.1.0/24:default:110", "network:10.50.2.0/24:default:", "network:10.50.3.0/24:default:"]);
    expect(r.snapshot.addresses[0]).toMatchObject({ ip: "10.50.1.10", kind: "reservation", mac: "aa:bb:cc:dd:ee:ff", hostname: "pc-10.corp.example" });
    expect(r.snapshot.records.map(x => `${x.type} ${x.name} ${x.value}`)).toEqual(["A pc-10.corp.example 10.50.1.10", "PTR 10.1.50.10.in-addr.arpa pc-10.corp.example"]);
    expect(r.snapshot.zones[0]).toMatchObject({ fqdn: "corp.example", kind: "authoritative", view: "default" });
    expect(r.snapshot.options).toEqual([expect.objectContaining({ level: "network", network: "10.50.1.0/24", code: 3, name: "routers", value: "10.50.1.1" })]);
    expect(calls.filter(c => c.url.pathname.endsWith("/subnet")).map(c => c.url.searchParams.get("_offset"))).toEqual(["0", "2"]);
    expect(new Set(calls.map(c => c.method))).toEqual(new Set(["GET"]));
    expect(calls.every(c => c.auth === "Token key-123")).toBe(true);
    expect(r).toMatchObject({ mode: "full", apiVersion: "ddi/v1" });
  });

  it("runs incrementally from a watermark with five minutes of overlap", async () => {
    calls.length = 0;
    const r = await fetchUddi({ apiKey: "key-123", pageSize: 50, since: "2026-11-25T10:00:00.000Z", http: { fetchImpl, ...noSleep } });
    expect(r.mode).toBe("incremental");
    const subnetCall = calls.find(c => c.url.pathname.endsWith("/ipam/subnet"))!;
    expect(subnetCall.url.searchParams.get("_filter")).toBe(`updated_at>"2026-11-25T09:55:00.000Z"`);
    expect(calls.find(c => c.url.pathname.endsWith("/ipam/ip_space"))!.url.searchParams.get("_filter")).toBeNull();
  });
});

describe("Microsoft collector script", () => {
  const script = readFileSync(new URL("../../../../scripts/collectors/microsoft-ddi-collector.ps1", import.meta.url), "utf8");
  it("only calls read-only cmdlets against DHCP, DNS and IPAM", () => {
    const cmdlets = [...script.matchAll(/\b([A-Z][a-z]+)-(Dhcp|Dns|Ipam)\w*/g)].map(m => m[0]);
    expect(cmdlets.length).toBeGreaterThan(5);
    expect(cmdlets.filter(c => !c.startsWith("Get-"))).toEqual([]);
  });
  it("writes the file names the importer understands", () => {
    for (const kind of ["DhcpScopes_Enhanced", "DhcpExclusionRanges_Optimized", "DhcpReservationsV4_Optimized", "DnsForwardZones", "DnsReverseZones", "DnsResourceRecords", "Subnets", "IPBlocks", "IPAddresses"]) {
      expect(script).toContain(`"${kind}"`);
    }
  });
});

describe("CMDB connector", () => {
  it("reads a CSV export with ServiceNow column names, keeping unknown columns as attributes", () => {
    const r = importCmdbCsv("sys_id,name,ip_address,mac_address,sys_class_name,location,cost_center\nabc1,srv-01,10.1.6.10,00-11-22-33-44-55,cmdb_ci_server,London HQ,CC42\nabc2,,10.1.6.11,,,,\nabc3,printer,not-an-ip,,,,\n");
    expect(r.snapshot.cmdbItems?.[0]).toMatchObject({ ciKey: "abc1", name: "srv-01", ip: "10.1.6.10", mac: "00:11:22:33:44:55", ciClass: "cmdb_ci_server", site: "London HQ", attributes: { cost_center: "CC42" } });
    expect(r.stats.ci).toEqual({ read: 3, imported: 1, merged: 0, skipped: 2 });
    expect(r.issues.map(i => i.code).sort()).toEqual(["INVALID_VALUE", "MISSING_NAME"]);
  });

  it("pages the ServiceNow Table API with GET only, for CIs that have an IP address", async () => {
    const all = Array.from({ length: 3 }, (_, i) => ({ sys_id: `s${i}`, name: `srv-${i}`, ip_address: `10.2.0.${i + 1}`, sys_class_name: "Server", location: "Porto", sys_updated_on: "2026-11-25 10:00:00" }));
    const calls: { method: string; url: URL; auth?: string }[] = [];
    const fetchImpl = mockFetch(url => { const o = Number(url.searchParams.get("sysparm_offset")), l = Number(url.searchParams.get("sysparm_limit")); return { body: { result: all.slice(o, o + l) } }; }, calls);
    const r = await fetchServiceNow({ instance: "https://acme.service-now.com", username: "synecc-ro", password: "pw", pageSize: 2, http: { fetchImpl, ...noSleep } });
    expect(r.snapshot.cmdbItems?.map(c => `${c.ciKey}:${c.ip}:${c.site}`)).toEqual(["s0:10.2.0.1:Porto", "s1:10.2.0.2:Porto", "s2:10.2.0.3:Porto"]);
    expect(r.snapshot.cmdbItems?.[0]?.sourceUpdatedAt).toBe("2026-11-25T10:00:00Z");
    expect(calls.map(c => c.url.searchParams.get("sysparm_offset"))).toEqual(["0", "2"]);
    expect(calls[0]!.url.searchParams.get("sysparm_query")).toContain("ip_addressISNOTEMPTY");
    expect(new Set(calls.map(c => c.method))).toEqual(new Set(["GET"]));
  });
});