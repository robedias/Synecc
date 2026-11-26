/**
 * Vendor-neutral snapshot produced by every connector (catalogue M04.1). Read-only: connectors only read.
 * Every input row ends up either imported or counted in `stats.skipped` with an issue explaining why,
 * so nothing is ever dropped silently (P1 exit criterion).
 */

export type Platform = "infoblox-nios" | "infoblox-uddi" | "microsoft-ipam" | "discovery" | "cmdb" | "monitoring";

export interface SourceRef { file: string; line: number }

/**
 * What the platform says about its own object: its key (Infoblox _ref, Universal DDI id), whether it is disabled,
 * and when it was created and last changed there. Optional: not every platform or export has them.
 */
export interface SourceMeta { sourceKey?: string; disabled?: boolean; sourceCreatedAt?: string; sourceUpdatedAt?: string }

export interface SubnetItem extends SourceMeta { network: string; kind: "network" | "container"; name?: string; comment?: string; view?: string; vlan?: string; attributes: Record<string, string>; ref: SourceRef }
export interface RangeItem extends SourceMeta { start: string; end: string; kind: "dhcp" | "reserved" | "exclusion" | "ipam"; name?: string; scope?: string; view?: string; servers: string[]; attributes?: Record<string, string>; ref: SourceRef }
export interface AddressItem extends SourceMeta { ip: string; kind: "fixed" | "host" | "reservation" | "ipam"; mac?: string; hostname?: string; view?: string; comment?: string; state?: string; attributes?: Record<string, string>; ref: SourceRef }
export interface DnsRecordItem extends SourceMeta {
  name: string; type: string; value: string; zone?: string; view?: string; ttl?: string; servers: string[]; ref: SourceRef;
  /** Dynamic (DDNS) record and its aging timestamp (Microsoft), last time the record was queried (Infoblox). */
  dynamic?: boolean; agingTimestamp?: string; lastQueried?: string;
  /** MX preference / SRV priority, weight and port. */
  priority?: number; weight?: number; port?: number;
}
/** Configuration item of a CMDB with an IP address (M04.6). ciKey: ServiceNow sys_id or the id of a CSV export. */
export interface CmdbItem extends SourceMeta {
  ciKey: string; name: string; ciClass?: string; ip?: string; mac?: string; fqdn?: string; site?: string; owner?: string; environment?: string; os?: string; status?: string;
  attributes?: Record<string, string>; ref: SourceRef;
}
/** DHCP or DNS server of a platform, with its DHCP failover relationship when it has one. */
export interface ServerItem {
  name: string; address?: string; roles: ("dhcp" | "dns" | "ipam")[]; version?: string;
  failover?: { name?: string; partner?: string; mode?: string; state?: string };
}
export interface InterfaceItem { name: string; ip?: string; mac?: string; vlan?: string; status?: "up" | "down" | "admin-down" | "unknown"; description?: string }
export interface DeviceItem {
  hostname: string; mgmtIp?: string; role: "router" | "switch" | "firewall" | "wlc" | "access-point" | "load-balancer" | "ddi-appliance" | "server" | "other";
  sourceKey?: string; vendor?: string; model?: string; os?: string; osVersion?: string; serial?: string; site?: string; status?: "up" | "down" | "unknown";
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
export interface ZoneItem extends SourceMeta {
  fqdn: string; kind: "authoritative" | "forward" | "delegated" | "reverse" | "conditional-forwarder" | "stub" | "secondary"; view?: string; signed?: boolean; ref: SourceRef;
  attributes?: Record<string, string>; soaSerial?: number; primaryServers?: string[]; secondaryServers?: string[];
  dynamicUpdate?: string; adIntegrated?: boolean; agingEnabled?: boolean; noRefreshHours?: number; refreshHours?: number;
}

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
  /** DHCP and DNS servers with failover state. */
  servers?: ServerItem[];
  /** CMDB configuration items (CMDB sources). */
  cmdbItems?: CmdbItem[];
}

export interface ImportIssue {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  ref?: SourceRef;
  /** Number of rows this issue stands for (one summary issue for a whole unsupported record type). */
  count?: number;
  /** The platform object that failed (kept in import_error for support; never shown to customers). */
  raw?: unknown;
}

export interface TypeStats { read: number; imported: number; merged: number; skipped: number }

export interface ImportResult {
  snapshot: Snapshot;
  /** Per input record type (for example "network", "fixedaddress", "IPAM_Subnets"). */
  stats: Record<string, TypeStats>;
  issues: ImportIssue[];
  /** full (default): everything the source has; incremental: only what changed since the watermark (nothing is removed). */
  mode?: "full" | "incremental";
  /** Highest change time seen, for the next incremental run. */
  watermark?: string;
  apiVersion?: string;
  /** False when the fetch stopped early: nothing is removed from SyNECC. */
  complete?: boolean;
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
