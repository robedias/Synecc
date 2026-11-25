/**
 * Import dry run: parse an export and print counts and issue codes only (no record values), so it is safe to run
 * on real customer exports. Nothing is written anywhere.
 *   pnpm run import:dry-run infoblox <file.csv> [more.csv ...]
 *   pnpm run import:dry-run microsoft <export folder>
 *   add --correlate to print correlation finding counts (M05.7)
 *   add --issues to also print the first 20 issues with their file and line (values included: local use only)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { correlate } from "@synecc/ddi-model";
import { importInfobloxCsv, importMicrosoftIpam, summarise, type ImportResult } from "./index.js";

function merge(results: ImportResult[]): ImportResult {
  const first = results[0];
  if (!first) throw new Error("Nothing to import");
  const out: ImportResult = { snapshot: { ...first.snapshot, subnets: [], ranges: [], addresses: [], records: [], zones: [] }, stats: {}, issues: [] };
  for (const r of results) {
    for (const k of ["subnets", "ranges", "addresses", "records", "zones"] as const) (out.snapshot[k] as unknown[]).push(...r.snapshot[k]);
    for (const [t, s] of Object.entries(r.stats)) {
      const o = (out.stats[t] ??= { read: 0, imported: 0, merged: 0, skipped: 0 });
      o.read += s.read; o.imported += s.imported; o.merged += s.merged; o.skipped += s.skipped;
    }
    out.issues.push(...r.issues);
  }
  return out;
}

function main(): void {
  const args = process.argv.slice(2);
  const showIssues = args.includes("--issues");
  const [platform, ...paths] = args.filter(a => !a.startsWith("--"));
  let result: ImportResult;
  const started = performance.now();
  if (platform === "infoblox") {
    if (!paths.length) throw new Error("Give one or more Infoblox CSV files");
    result = merge(paths.map(p => importInfobloxCsv(readFileSync(p, "utf8"), { file: p.replace(/^.*[\\/]/, "") })));
  } else if (platform === "microsoft") {
    const dir = paths[0];
    if (!dir || !statSync(dir).isDirectory()) throw new Error("Give the IPAM export folder");
    result = importMicrosoftIpam(readdirSync(dir).map(name => ({ name, text: readFileSync(join(dir, name), "utf8") })));
  } else {
    throw new Error("Usage: import:dry-run infoblox <file.csv...> | microsoft <folder> [--issues]");
  }
  console.info(summarise(result));
  console.info(`\nParsed in ${Math.round(performance.now() - started)} ms. Nothing was written.`);
  if (args.includes("--correlate")) {
    const s = result.snapshot;
    const t = performance.now();
    const c = correlate({
      subnets: s.subnets.filter(n => n.kind === "network").map((n, i) => ({ id: String(i), network: n.network })),
      addresses: s.addresses.map(a => ({ ip: a.ip, kind: a.kind === "reservation" ? "reservation" as const : "ipam" as const, source: s.platform })),
      dns: s.records.filter(r => r.type === "A" || r.type === "AAAA" || r.type === "PTR").map(r => ({ name: r.name, type: r.type as "A" | "AAAA" | "PTR", value: r.value, source: s.platform }))
    });
    const counts = new Map<string, number>();
    for (const e of c.endpoints) for (const f of e.findings) counts.set(f.code, (counts.get(f.code) ?? 0) + 1);
    console.info(`\nCorrelation: ${c.endpoints.length} endpoints in ${Math.round(performance.now() - t)} ms; ${c.endpoints.filter(e => !e.findings.length).length} fully consistent; ${c.rejected.length} rejected inputs`);
    for (const [code, n] of [...counts].sort((a, b) => b[1] - a[1])) console.info(`  ${code}: ${n}`);
  }
  if (showIssues) {
    console.info("\nFirst issues:");
    for (const i of result.issues.slice(0, 20)) console.info(`  ${i.severity} ${i.code} ${i.ref ? `${i.ref.file}:${i.ref.line}` : ""} ${i.message}`);
  }
}

try { main(); } catch (e) { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); }
