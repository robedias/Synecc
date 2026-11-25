/** Human-readable import summary (used by the dry-run CLI and, later, the import job report). */
import type { ImportResult } from "./model.js";

export function summarise(result: ImportResult): string {
  const lines: string[] = [];
  const s = result.snapshot;
  lines.push(`Platform: ${s.platform}`);
  lines.push(`Snapshot: ${s.subnets.length} subnets/containers, ${s.ranges.length} ranges, ${s.addresses.length} addresses, ${s.records.length} DNS records, ${s.zones.length} zones`);
  lines.push("");
  lines.push("Record type                         read  imported  merged  skipped");
  const types = Object.entries(result.stats).sort(([a], [b]) => a.localeCompare(b));
  let total = { read: 0, imported: 0, merged: 0, skipped: 0 };
  for (const [type, t] of types) {
    lines.push(`${type.padEnd(34)}${String(t.read).padStart(6)}${String(t.imported).padStart(10)}${String(t.merged).padStart(8)}${String(t.skipped).padStart(9)}`);
    total = { read: total.read + t.read, imported: total.imported + t.imported, merged: total.merged + t.merged, skipped: total.skipped + t.skipped };
  }
  lines.push(`${"TOTAL".padEnd(34)}${String(total.read).padStart(6)}${String(total.imported).padStart(10)}${String(total.merged).padStart(8)}${String(total.skipped).padStart(9)}`);
  const balanced = total.read === total.imported + total.merged + total.skipped;
  lines.push(balanced ? "Every row is accounted for (read = imported + merged + skipped)." : "WARNING: rows unaccounted for.");
  const bySev = (sev: string) => result.issues.filter(i => i.severity === sev);
  lines.push("");
  lines.push(`Issues: ${bySev("error").length} errors, ${bySev("warning").length} warnings, ${bySev("info").length} notes`);
  const byCode = new Map<string, number>();
  for (const i of result.issues) byCode.set(`${i.severity} ${i.code}`, (byCode.get(`${i.severity} ${i.code}`) ?? 0) + (i.count ?? 1));
  for (const [k, n] of [...byCode].sort((a, b) => b[1] - a[1])) lines.push(`  ${k}: ${n}`);
  return lines.join("\n");
}
