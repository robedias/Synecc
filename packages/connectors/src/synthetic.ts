/**
 * Synthetic snapshot generator for Dev and demos (AGENTS.md: Dev uses synthetic data only).
 * Deterministic, documentation-style names, and a controlled share of inconsistencies so that
 * correlation findings (missing PTR, IP outside subnets, not in IPAM, mismatches) have something to show.
 */
import { emptySnapshot, type ImportResult } from "./model.js";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function syntheticSnapshot(opts: { seed?: number; sites?: number; domain?: string } = {}): ImportResult {
  const r = rng(opts.seed ?? 42);
  const sites = opts.sites ?? 12;
  const domain = opts.domain ?? "corp.example";
  const snap = emptySnapshot("microsoft-ipam");
  const ref = { file: "synthetic", line: 0 };
  const roles = [["Users", 23], ["Wi-Fi", 23], ["Voice", 24], ["Servers", 26], ["Printers", 27], ["Management", 27], ["IoT", 25]] as const;
  snap.zones.push({ fqdn: domain, kind: "authoritative", ref }, { fqdn: "10.in-addr.arpa", kind: "reverse", ref });

  for (let s = 0; s < sites; s++) {
    const site = `Site ${String(s + 1).padStart(2, "0")}`;
    snap.subnets.push({ network: `10.${50 + s}.0.0/16`, kind: "container", name: `${site} block`, attributes: { Site: site }, ref });
    let third = 0;
    roles.forEach(([role, len], i) => {
      const network = `10.${50 + s}.${third}.0/${len}`;
      const vlan = String(100 + i * 10 + s);
      snap.subnets.push({ network, kind: "network", name: `${role} ${site}`, vlan, attributes: { Site: site, Role: role }, ref });
      const hosts = Math.min(2 ** (32 - len) - 2, role === "Servers" ? 40 : role === "Users" ? 120 : 30);
      if (role === "Users" || role === "Wi-Fi") snap.ranges.push({ start: `10.${50 + s}.${third}.50`, end: `10.${50 + s}.${third + 1}.250`, kind: "dhcp", name: `${role} ${site}`, scope: network, servers: ["dhcp01.example.net", "dhcp02.example.net"], ref });
      for (let h = 1; h <= hosts; h++) {
        const ip = `10.${50 + s}.${third + Math.floor(h / 256)}.${h % 256 || 1}`;
        const host = `${role.toLowerCase().replace(/[^a-z]/g, "")}-${s + 1}-${h}`;
        const fqdn = `${host}.${domain}`;
        const x = r();
        if (x > 0.08) snap.addresses.push({ ip, kind: role === "Users" || role === "Wi-Fi" ? "reservation" : "ipam", hostname: host, mac: Array.from({ length: 6 }, () => Math.floor(r() * 256).toString(16).padStart(2, "0")).join(":"), ref });
        if (role === "Servers" || role === "Printers" || role === "Management" || x > 0.6) {
          snap.records.push({ name: fqdn, type: "A", value: ip, zone: domain, servers: ["dns01.example.net"], ref });
          const y = r();
          const ptrName = `${ip.split(".").reverse().join(".")}.in-addr.arpa`;
          if (y > 0.25) snap.records.push({ name: ptrName, type: "PTR", value: y > 0.95 ? `old-${fqdn}` : fqdn, zone: "10.in-addr.arpa", servers: ["dns01.example.net"], ref });
        }
      }
      third += 2 ** Math.max(0, 24 - len) || 1;
    });
  }
  // Records that point outside every subnet (stale DNS).
  for (let i = 1; i <= 25; i++) snap.records.push({ name: `legacy-${i}.${domain}`, type: "A", value: `172.31.${i}.10`, zone: domain, servers: ["dns01.example.net"], ref });

  const n = (k: keyof typeof snap) => (snap[k] as unknown[]).length;
  const stats = Object.fromEntries((["subnets", "ranges", "addresses", "records", "zones"] as const).map(k => [`synthetic:${k}`, { read: n(k), imported: n(k), merged: 0, skipped: 0 }]));
  return { snapshot: snap, stats, issues: [] };
}
