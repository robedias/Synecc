/**
 * Vendor-neutral snapshot produced by every connector (catalogue M04.1). Read-only: connectors only read.
 * Every input row ends up either imported or counted in `stats.skipped` with an issue explaining why,
 * so nothing is ever dropped silently (P1 exit criterion).
 */

export type Platform = "infoblox-nios" | "infoblox-uddi" | "microsoft-ipam" | "discovery" | "cmdb" | "monitoring";

export interface SourceRef { file: string; line: number }

export interface SubnetItem { network: string; kind: "network" | "container"; name?: string; comment?: string; view?: string; vlan?: string; attributes: Record<string, string>; ref: SourceRef }
export interface RangeItem { start: string; end: string; kind: "dhcp" | "reserved" | "exclusion" | "ipam"; name?: string; scope?: string; view?: string; servers: string[]; ref: SourceRef }
export interface AddressItem { ip: string; kind: "fixed" | "host" | "reservation" | "ipam"; mac?: string; hostname?: string; view?: string; comment?: string; state?: string; ref: SourceRef }
export interface DnsRecordItem { name: string; type: string; value: string; zone?: string; view?: string; ttl?: string; servers: string[]; ref: SourceRef }
export interface InterfaceItem { name: string; ip?: string; mac?: string; vlan?: string; status?: "up" | "down" | "admin-down" | "unknown"; description?: string }
export interface DeviceItem {
  hostname: string; mgmtIp?: string; role: "router" | "switch" | "firewall" | "wlc" | "access-point" | "load-balancer" | "ddi-appliance" | "server" | "other";
  vendor?: string; model?: string; os?: string; osVersion?: string; serial?: string; site?: string; status?: "up" | "down" | "unknown";
  lastSeen?: string; endOfLife?: string; licenceExpiry?: string; attributes?: Record<string, string>; interfaces?: InterfaceItem[]; ref: SourceRef;
}
/**
 * DHCP option as set on the platform. level says where: server-wide, on a network (scope), on a range, on a fixed
 * address/reservation, or for a client class. network or ip locate it so SyNECC can tie it to a subnet and site.
 */
export interface DhcpOptionItem {
  level: "server" | "network" | "range" | "fixed" | "class";
  network?: string; ip?: string; target?: string; server?: string; vendorClass?: string; userClass?: string;
  code: number; name?: string; value: string; ref: SourceRef;
}
export interface DhcpLeaseItem {
  ip: string; mac?: string; clientId?: string; hostname?: string;
  state: "active" | "expired" | "free" | "backup" | "declined" | "abandoned" | "reserved" | "unknown";
  starts?: string; ends?: string; server?: string; ref: SourceRef;
}
export interface ZoneItem { fqdn: string; kind: "authoritative" | "forward" | "delegated" | "reverse" | "conditional-forwarder" | "stub"; view?: string; signed?: boolean; ref: SourceRef }

export interface Snapshot {
  platform: Platform;
  subnets: SubnetItem[];
  ranges: RangeItem[];
  addresses: AddressItem[];
  records: DnsRecordItem[];
  zones: ZoneItem[];
  /** Network devices (discovery, CMDB or monitoring sources). */
  devices?: DeviceItem[];
  /** DHCP options at every level (M06.3). */
  options?: DhcpOptionItem[];
  /** DHCP leases (M06.5). */
  leases?: DhcpLeaseItem[];
}

export interface ImportIssue {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  ref?: SourceRef;
  /** Number of rows this issue stands for (one summary issue for a whole unsupported record type). */
  count?: number;
}

export interface TypeStats { read: number; imported: number; merged: number; skipped: number }

export interface ImportResult {
  snapshot: Snapshot;
  /** Per input record type (for example "network", "fixedaddress", "IPAM_Subnets"). */
  stats: Record<string, TypeStats>;
  issues: ImportIssue[];
}

export function emptySnapshot(platform: Platform): Snapshot {
  return { platform, subnets: [], ranges: [], addresses: [], records: [], zones: [] };
}

/** Bookkeeping helper shared by importers: guarantees read = imported + merged + skipped for every type. */
export class Ledger {
  readonly stats: Record<string, TypeStats> = {};
  readonly issues: ImportIssue[] = [];
  private readonly summaries = new Map<string, ImportIssue>();

  private t(type: string): TypeStats { return (this.stats[type] ??= { read: 0, imported: 0, merged: 0, skipped: 0 }); }
  read(type: string): void { this.t(type).read++; }
  imported(type: string): void { this.t(type).imported++; }
  merged(type: string): void { this.t(type).merged++; }

  /** Skip one row with its own issue (errors and warnings worth looking at one by one). */
  skip(type: string, issue: ImportIssue): void { this.t(type).skipped++; this.issues.push(issue); }

  /** Skip one row under a shared summary issue (for example "record type not modelled yet"). */
  skipSummarised(type: string, code: string, severity: ImportIssue["severity"], message: string): void {
    this.t(type).skipped++;
    const key = `${type}|${code}`;
    let s = this.summaries.get(key);
    if (!s) { s = { severity, code, message, count: 0 }; this.summaries.set(key, s); this.issues.push(s); }
    s.count = (s.count ?? 0) + 1;
  }

  warn(issue: ImportIssue): void { this.issues.push(issue); }

  /** True when every type balances; used by tests and by the import job before it commits. */
  balanced(): boolean {
    return Object.values(this.stats).every(s => s.read === s.imported + s.merged + s.skipped);
  }
}
