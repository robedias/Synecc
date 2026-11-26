/** Runs one configured connector (catalogue M04.1): test the connection, or fetch a full snapshot. Read-only. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { importMicrosoftIpam } from "../microsoft-ipam.js";
import type { ImportResult } from "../model.js";
import type { HttpOptions } from "./http.js";
import { fetchUddi, testUddi } from "./infoblox-uddi.js";
import { fetchWapi, testWapi } from "./infoblox-wapi.js";
import { fetchServiceNow, importCmdbCsv, testServiceNow } from "../cmdb.js";

export type ConnectorKind = "infoblox-wapi" | "infoblox-uddi" | "microsoft-collector" | "cmdb-csv" | "servicenow-cmdb";

export interface ConnectorSpec {
  kind: ConnectorKind;
  baseUrl?: string | null;
  username?: string | null;
  secret?: string | null;
  options: { pageSize?: number; networkView?: string; dnsView?: string; version?: string; dropFolder?: string };
  http?: Partial<HttpOptions>;
  /** Incremental run since this watermark (Universal DDI only); omitted = full run. */
  since?: string;
}

/** Newest CMDB export (.csv) in a drop folder. */
export function newestCsv(dropFolder: string): string {
  const files = readdirSync(dropFolder).filter(f => /\.(csv|tsv|txt)$/i.test(f) && statSync(join(dropFolder, f)).isFile())
    .map(f => ({ f, t: statSync(join(dropFolder, f)).mtimeMs })).sort((a, b) => a.t - b.t);
  const last = files[files.length - 1];
  if (!last) throw new Error(`No .csv file in ${dropFolder}`);
  return join(dropFolder, last.f);
}

/** Newest IPAM_Export_* folder written by scripts/collectors/microsoft-ddi-collector.ps1. */
export function newestExport(dropFolder: string): string {
  const dirs = readdirSync(dropFolder).filter(d => /^IPAM_Export_\d{8}_\d{6}$/.test(d) && statSync(join(dropFolder, d)).isDirectory()).sort();
  const last = dirs[dirs.length - 1];
  if (!last) throw new Error(`No IPAM_Export_<timestamp> folder in ${dropFolder}`);
  return join(dropFolder, last);
}

function need(v: string | null | undefined, what: string): string {
  if (!v) throw new Error(`${what} is required for this connector`);
  return v;
}

export async function testConnector(c: ConnectorSpec): Promise<string> {
  switch (c.kind) {
    case "infoblox-wapi":
      return testWapi({ host: need(c.baseUrl, "Grid Master URL"), username: need(c.username, "User name"), password: need(c.secret, "Password"), version: c.options.version, http: c.http });
    case "infoblox-uddi":
      return testUddi({ host: c.baseUrl ?? undefined, apiKey: need(c.secret, "API key"), http: c.http });
    case "microsoft-collector": {
      const dir = newestExport(need(c.options.dropFolder, "Drop folder"));
      return `Found ${dir.split(/[\\/]/).pop()} with ${readdirSync(dir).length} files`;
    }
    case "cmdb-csv":
      return `Found ${newestCsv(need(c.options.dropFolder, "Drop folder")).split(/[\\/]/).pop()}`;
    case "servicenow-cmdb":
      return testServiceNow({ instance: need(c.baseUrl, "Instance URL"), username: need(c.username, "User name"), password: need(c.secret, "Password"), http: c.http });
  }
}

export async function runConnector(c: ConnectorSpec): Promise<ImportResult> {
  switch (c.kind) {
    case "infoblox-wapi":
      return fetchWapi({ host: need(c.baseUrl, "Grid Master URL"), username: need(c.username, "User name"), password: need(c.secret, "Password"), version: c.options.version,
        pageSize: c.options.pageSize, networkView: c.options.networkView, dnsView: c.options.dnsView, http: c.http });
    case "infoblox-uddi":
      return fetchUddi({ host: c.baseUrl ?? undefined, apiKey: need(c.secret, "API key"), pageSize: c.options.pageSize, http: c.http, since: c.since });
    case "microsoft-collector": {
      const dir = newestExport(need(c.options.dropFolder, "Drop folder"));
      return importMicrosoftIpam(readdirSync(dir).map(name => ({ name, text: readFileSync(join(dir, name), "utf8") })));
    }
    case "cmdb-csv": {
      const file = newestCsv(need(c.options.dropFolder, "Drop folder"));
      return importCmdbCsv(readFileSync(file, "utf8"), file.split(/[\\/]/).pop());
    }
    case "servicenow-cmdb":
      return fetchServiceNow({ instance: need(c.baseUrl, "Instance URL"), username: need(c.username, "User name"), password: need(c.secret, "Password"), pageSize: c.options.pageSize, http: c.http });
  }
}
