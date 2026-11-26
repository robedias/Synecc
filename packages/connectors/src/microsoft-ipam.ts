/**
 * Microsoft IPAM export importer (catalogue M04.3). Read-only: reads the tab-separated files written by the
 * IPAM export script (IPAM_<Kind>_<timestamp>.csv). Each file is optional; unknown files are reported.
 * The same scope or DNS record exported by several servers is merged once and counted as "merged".
 */
import { canonicalIp, canonicalPrefix, lowerName, maskToLength, normalizeMac } from "./net.js";
import { parseDelimited, withHeader } from "./csv.js";
import { emptySnapshot, Ledger, type DhcpOptionItem, type ImportResult, type SourceRef } from "./model.js";

export interface MicrosoftFile { name: string; text: string }

/** Kinds the importer understands, matched on the file name (IPAM_<Kind>_...). */
const KINDS = ["Subnets", "IPBlocks", "AddressRanges", "DhcpScopes_Enhanced", "DhcpExclusionRanges_Optimized", "DhcpReservationsV4_Optimized",
  "IPAddresses", "DnsResourceRecords", "DnsForwardZones", "DnsReverseZones", "DnsConditionalForwarders", "DhcpOptionValues", "DhcpLeasesV4", "DhcpFailover"] as const;

/** IPAM custom fields as written by Get-Ipam* CustomConfiguration: "Site=London;Building=B1". */
export function customFields(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) { const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim(); if (k && v) out[k] = v; }
  }
  return out;
}
const LEASE_STATE: Record<string, "active" | "expired" | "declined" | "reserved" | "unknown"> = {
  active: "active", activereservation: "active", offered: "active", expired: "expired", declined: "declined", inactivereservation: "reserved" };
/** Files that hold no new facts (derived views or server inventory) and are skipped on purpose. */
const DERIVED = ["IPsInExclusionRanges", "AddressSpace", "DnsServers", "ServerAccessStatus", "ServerConfig"];

type Kind = (typeof KINDS)[number];

export function kindOf(fileName: string): Kind | "derived" | undefined {
  const base = fileName.replace(/^.*[\\/]/, "");
  const m = /^IPAM_(.+?)_\d{8}_\d{6}\.csv$/i.exec(base);
  const k = m?.[1];
  if (!k) return undefined;
  if ((KINDS as readonly string[]).includes(k)) return k as Kind;
  return DERIVED.includes(k) ? "derived" : undefined;
}

export function importMicrosoftIpam(files: readonly MicrosoftFile[]): ImportResult {
  const snap = emptySnapshot("microsoft-ipam");
  const ledger = new Ledger();
  const scopeIndex = new Map<string, number>(); // start|end -> index in snap.ranges
  const recordIndex = new Map<string, number>(); // zone|name|type|value -> index in snap.records

  for (const f of files) {
    const file = f.name.replace(/^.*[\\/]/, "");
    if (/\.txt$/i.test(file)) continue; // export log and summary: human-readable, no data rows
    const kind = kindOf(f.name);
    if (!kind) { ledger.warn({ severity: "warning", code: "UNKNOWN_FILE", message: `${file}: not a recognised IPAM export file; ignored.` }); continue; }
    const { rows } = withHeader(parseDelimited(f.text, "\t"));
    if (kind === "derived") {
      const label = `${/^IPAM_(.+?)_\d{8}/i.exec(file)?.[1] ?? file} (not imported)`;
      for (let i = 0; i < rows.length; i++) { ledger.read(label); ledger.skipSummarised(label, "DERIVED_FILE", "info", `${file}: derived or inventory data, not imported (facts come from the other files).`); }
      continue;
    }
    for (const r of rows) {
      const ref: SourceRef = { file, line: r.line };
      ledger.read(kind);
      try {
        switch (kind) {
          case "Subnets":
          case "IPBlocks": {
            const { cidr, hostBitsCleared } = canonicalPrefix(r.get("NetworkId"));
            if (hostBitsCleared) ledger.warn({ severity: "warning", code: "HOST_BITS_SET", message: `${r.get("NetworkId")} has host bits set; stored as ${cidr}.`, ref });
            const vlan = /(?:^|[_\s])VL(?:AN)?[_\s-]?(\d{1,4})(?:$|[_\s])/i.exec(r.get("Name"))?.[1];
            const attributes = { ...(r.get("AddressCategory") ? { AddressCategory: r.get("AddressCategory") } : {}), ...customFields(r.get("CustomConfiguration")) };
            snap.subnets.push({ network: cidr, kind: kind === "IPBlocks" ? "container" : "network", name: r.get("Name") || undefined, vlan: r.get("VlanId") || vlan, attributes, ref });
            ledger.imported(kind);
            break;
          }
          case "AddressRanges":
          case "DhcpScopes_Enhanced": {
            const start = canonicalIp(r.get("StartIPAddress"));
            const end = canonicalIp(r.get("EndIPAddress"));
            const server = r.get("ServerName") || r.get("ServiceInstance");
            const dhcp = kind === "DhcpScopes_Enhanced" || r.get("ManagedByService") === "MS DHCP";
            const key = `${dhcp ? "dhcp" : "ipam"}|${start}|${end}`;
            const existing = scopeIndex.get(key);
            if (existing !== undefined) {
              const range = snap.ranges[existing]!;
              if (server && !range.servers.includes(server)) range.servers.push(server);
              // The DHCP scope carries the descriptive name; IPAM address ranges are named after their bounds.
              if (kind === "DhcpScopes_Enhanced" && r.get("Name")) range.name = r.get("Name");
              range.scope ??= r.get("ScopeId") || undefined;
              ledger.merged(kind);
              break;
            }
            scopeIndex.set(key, snap.ranges.length);
            snap.ranges.push({ start, end, kind: dhcp ? "dhcp" : "ipam", name: r.get("Name") || undefined, scope: r.get("ScopeId") || undefined, servers: server ? [server] : [], ref });
            ledger.imported(kind);
            break;
          }
          case "DhcpExclusionRanges_Optimized":
            snap.ranges.push({ start: canonicalIp(r.get("ExclusionStartIP")), end: canonicalIp(r.get("ExclusionEndIP")), kind: "exclusion", scope: r.get("ScopeId") || undefined, name: r.get("ScopeName") || undefined, servers: r.get("DHCP_Server") ? [r.get("DHCP_Server")] : [], ref });
            ledger.imported(kind);
            break;
          case "DhcpReservationsV4_Optimized":
            snap.addresses.push({ ip: canonicalIp(r.get("IPAddress")), kind: "reservation", mac: normalizeMac(r.get("ClientId")), hostname: r.get("Name") || undefined, comment: r.get("Description") || undefined, ref });
            ledger.imported(kind);
            break;
          case "IPAddresses":
            snap.addresses.push({ ip: canonicalIp(r.get("IpAddress")), kind: "ipam", mac: normalizeMac(r.get("MACAddress")), hostname: r.get("DeviceName") || undefined, state: r.get("AddressState") || r.get("AssignmentType") || undefined, ref });
            ledger.imported(kind);
            break;
          case "DnsResourceRecords": {
            const zone = lowerName(r.get("ZoneName"));
            const rn = r.get("RecordName");
            const name = rn === "@" || rn === "" ? zone : `${lowerName(rn)}.${zone}`;
            const type = r.get("RecordType").toUpperCase();
            let value = r.get("RecordData");
            if (type === "A" || type === "AAAA") value = canonicalIp(value);
            else if (type === "PTR" || type === "CNAME" || type === "NS") value = lowerName(value);
            const key = `${zone}|${name}|${type}|${value}`;
            const server = r.get("ServerName");
            const existing = recordIndex.get(key);
            if (existing !== undefined) {
              const rec = snap.records[existing]!;
              if (server && !rec.servers.includes(server)) rec.servers.push(server);
              ledger.merged(kind);
              break;
            }
            recordIndex.set(key, snap.records.length);
            const stamp = r.get("Timestamp");
            const aging = stamp && !Number.isNaN(Date.parse(stamp)) ? new Date(stamp).toISOString() : undefined;
            const srv = type === "SRV" || type === "MX" ? value.split(/\s+/).map(Number) : [];
            snap.records.push({ name, type, value, zone, ttl: r.get("TimeToLive") || undefined, servers: server ? [server] : [], ref,
              ...(aging ? { dynamic: true, agingTimestamp: aging } : {}),
              ...(type === "SRV" && srv.length >= 3 ? { priority: srv[0], weight: srv[1], port: srv[2] } : type === "MX" && srv.length ? { priority: srv[0] } : {}) });
            ledger.imported(kind);
            break;
          }
          case "DnsForwardZones":
          case "DnsReverseZones": {
            const zt = r.get("ZoneType").toLowerCase();
            const hours = (k: string) => (/^\d+$/.test(r.get(k)) ? Number(r.get(k)) : undefined);
            const flag = (k: string) => (r.get(k) ? r.get(k).toLowerCase() === "true" : undefined);
            snap.zones.push({ fqdn: lowerName(r.get("ZoneName")), kind: kind === "DnsReverseZones" ? "reverse" : zt === "secondary" ? "secondary" : zt === "stub" ? "stub" : zt === "forwarder" ? "conditional-forwarder" : "authoritative",
              signed: r.get("IsSigned").toLowerCase() === "true", dynamicUpdate: r.get("DynamicUpdate") || undefined, adIntegrated: flag("IsDsIntegrated"),
              agingEnabled: flag("AgingEnabled"), noRefreshHours: hours("NoRefreshHours"), refreshHours: hours("RefreshHours"), ref });
            ledger.imported(kind);
            break;
          }
          case "DhcpOptionValues": {
            const level = (r.get("Level") || "server").toLowerCase();
            const code = Number(r.get("OptionId"));
            if (!Number.isInteger(code) || code < 0 || code > 255) throw new Error(`option id ${r.get("OptionId")}`);
            const len = r.get("SubnetMask") ? maskToLength(r.get("SubnetMask")) : undefined;
            const network = level === "network" && r.get("ScopeId") && len !== undefined ? canonicalPrefix(`${r.get("ScopeId")}/${len}`).cidr : undefined;
            const ip = level === "fixed" && r.get("ReservedIP") ? canonicalIp(r.get("ReservedIP")) : undefined;
            const lv: DhcpOptionItem["level"] = level === "network" ? "network" : level === "fixed" ? "fixed" : "server";
            (snap.options ??= []).push({ level: lv, network, ip, target: network ?? ip ?? r.get("ServerName"), server: r.get("ServerName") || undefined, code, name: r.get("Name") || undefined,
              value: r.get("Value"), vendorClass: r.get("VendorClass") || undefined, userClass: r.get("UserClass") || undefined, ref });
            ledger.imported(kind);
            break;
          }
          case "DhcpFailover":
            (snap.servers ??= []).push({ name: r.get("ServerName"), roles: ["dhcp"], failover: { name: r.get("Name") || undefined, partner: r.get("PartnerServer") || undefined,
              mode: r.get("Mode") || undefined, state: r.get("State") ? r.get("State").replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase() : undefined } });
            ledger.imported(kind);
            break;
          case "DhcpLeasesV4":
            (snap.leases ??= []).push({ ip: canonicalIp(r.get("IPAddress")), mac: normalizeMac(r.get("ClientId")), clientId: r.get("ClientId") || undefined, hostname: r.get("HostName") || undefined,
              state: LEASE_STATE[r.get("AddressState").toLowerCase()] ?? "unknown", ends: r.get("LeaseExpiryTime") || undefined, server: r.get("ServerName") || undefined, ref });
            ledger.imported(kind);
            break;
          case "DnsConditionalForwarders":
            snap.zones.push({ fqdn: lowerName(r.get("ZoneName")), kind: "conditional-forwarder", ref });
            ledger.imported(kind);
            break;
        }
      } catch (e) {
        ledger.skip(kind, { severity: "error", code: "INVALID_VALUE", message: `${kind}: ${e instanceof Error ? e.message : String(e)}`, ref });
      }
    }
  }
  return { snapshot: snap, stats: ledger.stats, issues: ledger.issues };
}
