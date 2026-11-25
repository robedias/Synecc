/**
 * Infoblox NIOS CSV export importer (catalogue M04.2). Read-only: parses the file Grid Manager's CSV export produces.
 * Format: rows "header-<type>,col*,..." define the columns for the following "<type>,..." data rows.
 * Columns can differ per file (extensible attributes appear as EA-<name>), so headers are read per file.
 */
import { lowerName, canonicalIp, canonicalPrefix, normalizeMac } from "./net.js";
import { parseDelimited } from "./csv.js";
import { emptySnapshot, Ledger, type ImportResult, type SourceRef } from "./model.js";

/** Record types SyNECC does not model yet: counted and reported once per type, never dropped silently. */
const NOT_MODELLED = new Set([
  "optiondefinition", "ipv6optiondefinition", "optionspace", "ipv6optionspace", "optionfilter", "dhcpfingerprint", "dhcpmacfilter",
  "macfilteraddress", "griddhcp", "griddns", "member", "memberdhcp", "memberdns", "upgrade_group", "namedacl", "namedaclitem",
  "nsgroup", "ruleset", "blacklistrule", "dns64synthesisgroup", "networkview", "view", "vlanview", "dhcpfailoverassoc",
  "dtcmonitorhttp", "dtcmonitoricmp", "dtcmonitorpdp", "dtcmonitorsnmp", "dtcmonitorsip", "ipv6dhcprange", "nsrecord"
]);
const GENERIC_RECORDS: Record<string, { type: string; value: (g: (c: string) => string) => string }> = {
  cnamerecord: { type: "CNAME", value: g => g("canonical_name") },
  dnamerecord: { type: "DNAME", value: g => g("target") },
  mxrecord: { type: "MX", value: g => `${g("priority")} ${g("mx")}` },
  txtrecord: { type: "TXT", value: g => g("text") },
  srvrecord: { type: "SRV", value: g => `${g("priority")} ${g("weight")} ${g("port")} ${g("target")}` },
  caarecord: { type: "CAA", value: g => `${g("ca_flag")} ${g("ca_tag")} ${g("ca_value")}` },
  aliasrecord: { type: "ALIAS", value: g => `${g("target_type")} ${g("target_name")}` }
};

export interface InfobloxOptions {
  /** Label of the file, used in issue references (for example the sheet or file name). */
  file: string;
}

export function importInfobloxCsv(text: string, opts: InfobloxOptions): ImportResult {
  const snap = emptySnapshot("infoblox-nios");
  const ledger = new Ledger();
  const headers = new Map<string, Map<string, number>>();
  const hostAddressSeen = new Set<string>();

  for (const rec of parseDelimited(text, ",")) {
    const ref: SourceRef = { file: opts.file, line: rec.line };
    const kind = (rec.cells[0] ?? "").trim().toLowerCase();
    if (kind.startsWith("header-")) {
      headers.set(kind.slice(7), new Map(rec.cells.map((c, i) => [c.trim().replace(/\*$/, ""), i])));
      continue;
    }
    if (kind === "" && rec.cells.every(c => c.trim() === "")) continue; // blank line
    const cols = headers.get(kind);
    if (!cols) {
      ledger.read("(unrecognised row)");
      ledger.skip("(unrecognised row)", { severity: "error", code: "UNRECOGNISED_ROW", message: `Row type "${(rec.cells[0] ?? "").slice(0, 60)}" has no header-${kind} row before it (possibly a broken multi-line cell).`, ref });
      continue;
    }
    ledger.read(kind);
    const get = (c: string) => { const i = cols.get(c); return i === undefined ? "" : (rec.cells[i] ?? "").trim(); };
    const view = get("network_view") || get("view") || undefined;
    const attributes = (): Record<string, string> => {
      const a: Record<string, string> = {};
      for (const [name, i] of cols) if (name.startsWith("EA-")) { const v = (rec.cells[i] ?? "").trim(); if (v) a[name.slice(3)] = v; }
      return a;
    };
    const bad = (e: unknown) => ledger.skip(kind, { severity: "error", code: "INVALID_VALUE", message: `${kind}: ${e instanceof Error ? e.message : String(e)}`, ref });

    try {
      switch (kind) {
        case "network":
        case "networkcontainer":
        case "ipv6network":
        case "ipv6networkcontainer": {
          const v6 = kind.startsWith("ipv6");
          const { cidr, hostBitsCleared } = canonicalPrefix(get("address"), v6 ? get("cidr") : get("netmask"));
          if (hostBitsCleared) ledger.warn({ severity: "warning", code: "HOST_BITS_SET", message: `${get("address")} has host bits set; stored as ${cidr}.`, ref });
          const attrs = attributes();
          snap.subnets.push({ network: cidr, kind: kind.endsWith("container") ? "container" : "network", comment: get("comment") || undefined, name: get("comment") || undefined, view, vlan: get("vlans") || attrs["VLAN"] || undefined, attributes: attrs, ref });
          ledger.imported(kind);
          break;
        }
        case "dhcprange":
        case "reservedrange":
          snap.ranges.push({ start: canonicalIp(get("start_address")), end: canonicalIp(get("end_address")), kind: kind === "dhcprange" ? "dhcp" : "reserved", name: get("name") || undefined, view, servers: [get("member"), get("ms_server")].filter(Boolean), ref });
          ledger.imported(kind);
          break;
        case "fixedaddress":
          snap.addresses.push({ ip: canonicalIp(get("ip_address")), kind: "fixed", mac: normalizeMac(get("mac_address")), hostname: get("name") || undefined, view, comment: get("comment") || undefined, ref });
          ledger.imported(kind);
          break;
        case "hostrecord": {
          // DNS side of a host: one A/AAAA per address (the addresses themselves come from hostaddress rows).
          const fqdn = lowerName(get("fqdn"));
          const dns = get("configure_for_dns").toLowerCase() !== "false";
          const addrs = [...get("addresses").split(","), ...get("ipv6_addresses").split(",")].map(a => a.trim()).filter(Boolean);
          if (dns) for (const a of addrs) {
            const ip = canonicalIp(a);
            snap.records.push({ name: fqdn, type: ip.includes(":") ? "AAAA" : "A", value: ip, view: get("view") || undefined, ttl: get("ttl") || undefined, servers: [], ref });
          }
          ledger.imported(kind);
          break;
        }
        case "hostaddress":
        case "ipv6hostaddress": {
          const ip = canonicalIp(get("address"));
          const key = `${get("network_view")}|${ip}|${lowerName(get("parent"))}`;
          if (hostAddressSeen.has(key)) { ledger.merged(kind); break; }
          hostAddressSeen.add(key);
          snap.addresses.push({ ip, kind: "host", mac: normalizeMac(get("mac_address")), hostname: lowerName(get("parent")) || undefined, view: get("network_view") || undefined, ref });
          ledger.imported(kind);
          break;
        }
        case "arecord":
        case "aaaarecord":
          snap.records.push({ name: lowerName(get("fqdn")), type: kind === "arecord" ? "A" : "AAAA", value: canonicalIp(get("address")), view: get("view") || undefined, ttl: get("ttl") || undefined, servers: [], ref });
          ledger.imported(kind);
          break;
        case "ptrrecord": {
          const address = get("address");
          const owner = get("fqdn") || (address ? reverseName(canonicalIp(address)) : "");
          if (!owner) throw new Error("PTR record has neither fqdn nor address");
          snap.records.push({ name: lowerName(owner), type: "PTR", value: lowerName(get("dname")), view: get("view") || undefined, ttl: get("ttl") || undefined, servers: [], ref });
          ledger.imported(kind);
          break;
        }
        case "authzone":
        case "delegatedzone":
        case "forwardzone": {
          const format = get("zone_format").toUpperCase();
          snap.zones.push({ fqdn: lowerName(get("fqdn")), kind: kind === "delegatedzone" ? "delegated" : kind === "forwardzone" ? "forward" : format === "FORWARD" ? "authoritative" : "reverse", view: get("view") || undefined, ref });
          ledger.imported(kind);
          break;
        }
        default: {
          const generic = GENERIC_RECORDS[kind];
          if (generic) {
            snap.records.push({ name: lowerName(get("fqdn")), type: generic.type, value: generic.value(get).trim(), view: get("view") || undefined, ttl: get("ttl") || undefined, servers: [], ref });
            ledger.imported(kind);
          } else if (NOT_MODELLED.has(kind)) {
            ledger.skipSummarised(kind, "NOT_MODELLED", "info", `${kind}: grid configuration, not modelled in SyNECC v1.`);
          } else {
            ledger.skipSummarised(kind, "UNKNOWN_TYPE", "warning", `${kind}: record type unknown to this importer.`);
          }
        }
      }
    } catch (e) {
      bad(e);
    }
  }
  return { snapshot: snap, stats: ledger.stats, issues: ledger.issues };
}

/** 10.1.2.3 -> 3.2.1.10.in-addr.arpa; IPv6 -> nibble ip6.arpa. */
export function reverseName(ip: string): string {
  if (!ip.includes(":")) return `${ip.split(".").reverse().join(".")}.in-addr.arpa`;
  const groups = ip.split("::");
  const head = groups[0] ? groups[0].split(":") : [];
  const tail = groups[1] ? groups[1].split(":") : [];
  const full = [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail].map(g => g.padStart(4, "0")).join("");
  return `${full.split("").reverse().join(".")}.ip6.arpa`;
}
