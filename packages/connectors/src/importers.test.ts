/**
 * Importer tests on synthetic fixtures that mirror the real export layouts (no customer data in the repository).
 * Exit criterion P1: every row is imported, merged or skipped with a reason; nothing disappears silently.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { correlate } from "@synecc/ddi-model";
import { importInfobloxCsv, importMicrosoftIpam, parseDelimited, reverseName, maskToLength, normalizeMac, summarise, type ImportResult } from "./index.js";

const fixture = (p: string) => new URL(`../fixtures/${p}`, import.meta.url);
const balanced = (r: ImportResult) => Object.values(r.stats).every(s => s.read === s.imported + s.merged + s.skipped);

describe("delimited parser", () => {
  it("handles quotes, escaped quotes, embedded newlines, CRLF and BOM", () => {
    const recs = parseDelimited('﻿a,"b,1","say ""hi"""\r\n"multi\nline",x,\r\n');
    expect(recs).toEqual([{ line: 1, cells: ["a", "b,1", 'say "hi"'] }, { line: 2, cells: ["multi\nline", "x", ""] }]);
  });
});

describe("helpers", () => {
  it("converts masks, MACs and reverse names", () => {
    expect([maskToLength("255.255.254.0"), maskToLength("255.255.255.192")]).toEqual([23, 26]);
    expect(() => maskToLength("255.0.255.0")).toThrow(/Non-contiguous/);
    expect([normalizeMac("00-0B-85-17-78-70"), normalizeMac("000b.8517.7870"), normalizeMac("nope")]).toEqual(["00:0b:85:17:78:70", "00:0b:85:17:78:70", undefined]);
    expect(reverseName("10.40.6.10")).toBe("10.6.40.10.in-addr.arpa");
    expect(reverseName("2001:db8::1")).toBe("1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa");
  });
});

describe("Infoblox NIOS CSV importer", () => {
  const result = importInfobloxCsv(readFileSync(fixture("infoblox/nios-export.csv"), "utf8"), { file: "nios-export.csv" });
  const s = result.snapshot;

  it("imports networks, containers, IPv6, ranges, addresses, records and zones", () => {
    expect(s.subnets.map(n => `${n.kind}:${n.network}`)).toEqual(["container:10.40.0.0/16", "network:10.40.2.0/23", "network:10.40.6.0/26", "network:10.40.9.0/24", "network:2001:db8:101::/48"]);
    expect(s.subnets[1]?.attributes).toEqual({ Country: "GB", Site: "London HQ" });
    expect(s.ranges).toMatchObject([{ start: "10.40.2.50", end: "10.40.3.250", kind: "dhcp", servers: ["ib-member-01.example.net"] }]);
    expect(s.addresses.map(a => `${a.kind}:${a.ip}:${a.mac ?? ""}`)).toEqual(["fixed:10.40.6.20:00:0b:85:17:78:70", "host:10.40.6.10:"]);
    expect(s.records.map(r => `${r.type} ${r.name} ${r.value}`)).toEqual([
      "A app01.corp.example 10.40.6.10", "A web.corp.example 10.40.6.11", "PTR 10.6.40.10.in-addr.arpa app01.corp.example",
      "CNAME www.corp.example web.corp.example", "MX corp.example 10 mail.corp.example"]);
    expect(s.zones.map(z => `${z.kind}:${z.fqdn}`)).toEqual(["authoritative:corp.example", "reverse:40.10.in-addr.arpa"]);
  });

  it("accounts for every row: merged duplicates, skipped configuration, reported errors", () => {
    expect(balanced(result)).toBe(true);
    expect(result.stats.hostaddress).toEqual({ read: 2, imported: 1, merged: 1, skipped: 0 });
    expect(result.stats.network).toEqual({ read: 4, imported: 3, merged: 0, skipped: 1 });
    expect(result.stats.dhcpfingerprint).toEqual({ read: 2, imported: 0, merged: 0, skipped: 2 });
    const codes = result.issues.map(i => `${i.severity}:${i.code}${i.ref ? `@${i.ref.line}` : ""}`);
    expect(codes).toContain("warning:HOST_BITS_SET@8");
    expect(codes).toContain("error:INVALID_VALUE@9");
    expect(codes).toContain("info:NOT_MODELLED");
    expect(codes.some(c => c.startsWith("error:UNRECOGNISED_ROW"))).toBe(true);
    expect(result.issues.find(i => i.code === "NOT_MODELLED" && i.message.startsWith("dhcpfingerprint"))?.count).toBe(2);
  });

  it("feeds the correlation engine", () => {
    const c = correlate({ subnets: s.subnets.map((n, i) => ({ id: `n${i}`, network: n.network })), addresses: s.addresses.map(a => ({ ip: a.ip, kind: a.kind === "host" || a.kind === "fixed" ? "ipam" as const : "ipam" as const, source: "infoblox" })),
      dns: s.records.filter(r => ["A", "AAAA", "PTR"].includes(r.type)).map(r => ({ name: r.name, type: r.type as "A" | "AAAA" | "PTR", value: r.value, source: "infoblox" })) });
    expect(c.endpoints.find(e => e.ip === "10.40.6.10")?.findings).toEqual([]);
    expect(c.endpoints.find(e => e.ip === "10.40.6.11")?.findings.map(f => f.code)).toEqual(["A_WITHOUT_PTR", "NOT_IN_IPAM"]);
  });

  it("prints a readable summary", () => {
    const text = summarise(result);
    expect(text).toContain("Every row is accounted for");
    expect(text).toMatch(/network\s+4\s+3\s+0\s+1/);
  });
});

describe("Microsoft IPAM export importer", () => {
  const dir = fixture("microsoft/");
  const files = readdirSync(dir).map(name => ({ name, text: readFileSync(new URL(name, dir), "utf8") }));
  const result = importMicrosoftIpam([...files, { name: "IPAM_Export_Log_20260101_120000.txt", text: "log" }, { name: "notes.csv", text: "a\tb" }]);
  const s = result.snapshot;

  it("imports subnets with VLAN from the name, blocks, scopes, reservations, addresses, records and zones", () => {
    expect(s.subnets.map(n => `${n.kind}:${n.network}:${n.vlan ?? ""}`)).toEqual(["container:10.20.0.0/16:", "network:10.20.24.0/23:1520", "network:192.0.2.0/29:"]);
    expect(s.ranges).toMatchObject([{ start: "10.20.24.100", end: "10.20.24.200", kind: "dhcp", servers: ["dhcp01.example.net", "dhcp02.example.net"] }]);
    expect(s.addresses.map(a => `${a.kind}:${a.ip}:${a.mac}`)).toEqual(["reservation:10.20.24.95:84:25:3f:95:ee:6e", "ipam:10.20.24.10:00:11:22:33:44:55"]);
    expect(s.records.map(r => `${r.type} ${r.name} ${r.value} [${r.servers.join(",")}]`)).toEqual([
      "A srv-ex01.corp.example.net 10.20.24.10 [dns01.example.net,dns02.example.net]",
      "PTR 10.24.20.10.in-addr.arpa srv-ex01.corp.example.net [dns01.example.net]",
      "NS corp.example.net dns01.example.net [dns01.example.net]"]);
    expect(s.zones.map(z => `${z.kind}:${z.fqdn}`)).toEqual(["authoritative:corp.example.net", "reverse:20.10.in-addr.arpa"]);
  });

  it("merges the same scope and record from several servers, and accounts for every row", () => {
    expect(balanced(result)).toBe(true);
    expect(result.stats.DhcpScopes_Enhanced).toEqual({ read: 2, imported: 1, merged: 1, skipped: 0 });
    expect(result.stats.DnsResourceRecords).toEqual({ read: 4, imported: 3, merged: 1, skipped: 0 });
    expect(result.stats.IPAddresses).toEqual({ read: 2, imported: 1, merged: 0, skipped: 1 });
    expect(result.issues.map(i => i.code)).toEqual(expect.arrayContaining(["INVALID_VALUE", "DERIVED_FILE", "UNKNOWN_FILE"]));
  });

  it("correlates a Microsoft host end to end: subnet, IPAM, DNS A and PTR", () => {
    const c = correlate({
      subnets: s.subnets.map((n, i) => ({ id: `n${i}`, network: n.network })),
      addresses: s.addresses.map(a => ({ ip: a.ip, kind: a.kind === "reservation" ? "reservation" as const : "ipam" as const, source: "ms" })),
      dns: s.records.filter(r => ["A", "AAAA", "PTR"].includes(r.type)).map(r => ({ name: r.name, type: r.type as "A" | "AAAA" | "PTR", value: r.value, source: "ms" }))
    });
    const e = c.endpoints.find(x => x.ip === "10.20.24.10");
    expect([e?.subnetId, e?.findings.length, e?.names]).toEqual(["n1", 0, ["srv-ex01.corp.example.net"]]);
  });
});

describe("Microsoft DHCP options, leases and IPAM custom fields", () => {
  const tsv = (rows: string[][]) => rows.map(r => r.map(c => `"${c}"`).join("\t")).join("\n");
  const r = importMicrosoftIpam([
    { name: "IPAM_Subnets_20261126_101010.csv", text: tsv([["Name", "NetworkId", "PrefixLength", "AddressCategory", "AddressFamily", "VlanId", "CustomConfiguration"],
      ["Users", "10.60.1.0/24", "24", "Private", "IPv4", "110", "Site=Porto;Building=B2;Country=PT"]]) },
    { name: "IPAM_DhcpOptionValues_20261126_101010.csv", text: tsv([["ServerName", "Level", "ScopeId", "SubnetMask", "ReservedIP", "OptionId", "Name", "Value", "VendorClass", "UserClass"],
      ["dhcp01", "server", "", "", "", "6", "DNS Servers", "10.0.0.53, 10.0.1.53", "", ""],
      ["dhcp01", "network", "10.60.1.0", "255.255.255.0", "", "3", "Router", "10.60.1.1", "", ""],
      ["dhcp01", "fixed", "10.60.1.0", "255.255.255.0", "10.60.1.20", "12", "Host Name", "printer", "", ""]]) },
    { name: "IPAM_DhcpFailover_20261126_101010.csv", text: tsv([["ServerName", "Name", "PartnerServer", "Mode", "State", "ScopeIds"], ["dhcp01", "fo-1", "dhcp02", "HotStandby", "CommunicationInterrupted", "10.60.1.0"]]) },
    { name: "IPAM_DnsResourceRecords_20261126_101010.csv", text: tsv([["RecordName", "RecordType", "RecordData", "TimeToLive", "Timestamp", "ZoneName", "ServerName"],
      ["pc50", "A", "10.60.1.50", "1200", "2026-10-01T08:00:00.0000000Z", "corp.example", "dc01"], ["_ldap._tcp", "SRV", "0 100 389 dc01.corp.example", "600", "", "corp.example", "dc01"]]) },
    { name: "IPAM_DhcpLeasesV4_20261126_101010.csv", text: tsv([["ServerName", "ScopeId", "IPAddress", "ClientId", "HostName", "AddressState", "LeaseExpiryTime"],
      ["dhcp01", "10.60.1.0", "10.60.1.50", "aa-bb-cc-dd-ee-01", "pc50", "Active", "2026-11-27T10:00:00.0000000Z"],
      ["dhcp01", "10.60.1.0", "10.60.1.20", "aa-bb-cc-dd-ee-02", "printer", "InactiveReservation", ""]]) }
  ]);
  it("reads custom fields as attributes and the VLAN id", () => {
    expect(r.snapshot.subnets[0]).toMatchObject({ network: "10.60.1.0/24", vlan: "110", attributes: { AddressCategory: "Private", Site: "Porto", Building: "B2", Country: "PT" } });
  });
  it("reads options at server, scope and reservation level", () => {
    expect(r.snapshot.options?.map(o => `${o.level}:${o.network ?? o.ip ?? o.target}:${o.code}=${o.value}`)).toEqual([
      "server:dhcp01:6=10.0.0.53, 10.0.1.53", "network:10.60.1.0/24:3=10.60.1.1", "fixed:10.60.1.20:12=printer"]);
  });
  it("reads failover state and dynamic records with their aging timestamp", () => {
    expect(r.snapshot.servers).toEqual([{ name: "dhcp01", roles: ["dhcp"], failover: { name: "fo-1", partner: "dhcp02", mode: "HotStandby", state: "communication-interrupted" } }]);
    expect(r.snapshot.records[0]).toMatchObject({ name: "pc50.corp.example", dynamic: true, agingTimestamp: "2026-10-01T08:00:00.000Z" });
    expect(r.snapshot.records[1]).toMatchObject({ type: "SRV", priority: 0, weight: 100, port: 389 });
    expect(r.snapshot.records[1]?.dynamic).toBeUndefined();
  });
  it("reads leases with their state", () => {
    expect(r.snapshot.leases?.map(l => `${l.ip}:${l.mac}:${l.state}`)).toEqual(["10.60.1.50:aa:bb:cc:dd:ee:01:active", "10.60.1.20:aa:bb:cc:dd:ee:02:reserved"]);
    expect(r.stats.DhcpLeasesV4).toEqual({ read: 2, imported: 2, merged: 0, skipped: 0 });
  });
});