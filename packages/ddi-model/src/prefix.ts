/**
 * IPv4 and IPv6 prefix engine (catalogue M05, M11.1).
 * Addresses are held as bigint so both families share one code path.
 * References: RFC 4632 (CIDR), RFC 4291 (IPv6 addressing), RFC 5952 (IPv6 text form).
 */

export type Family = 4 | 6;

export interface Prefix {
  readonly family: Family;
  /** Network address as an unsigned integer (host bits are zero). */
  readonly network: bigint;
  readonly length: number;
}

export class PrefixError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrefixError";
  }
}

export const bitsOf = (family: Family): number => (family === 4 ? 32 : 128);

const maxOf = (family: Family): bigint => (1n << BigInt(bitsOf(family))) - 1n;

function parseIPv4(text: string): bigint {
  const parts = text.split(".");
  if (parts.length !== 4) throw new PrefixError(`Invalid IPv4 address: ${text}`);
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || (part.length > 1 && part.startsWith("0"))) {
      throw new PrefixError(`Invalid IPv4 address: ${text}`);
    }
    const octet = Number(part);
    if (octet > 255) throw new PrefixError(`Invalid IPv4 address: ${text}`);
    value = (value << 8n) | BigInt(octet);
  }
  return value;
}

function parseIPv6(text: string): bigint {
  const lower = text.toLowerCase();
  if (!/^[0-9a-f:]+$/.test(lower) || lower.includes(":::")) {
    throw new PrefixError(`Invalid IPv6 address: ${text}`);
  }
  const halves = lower.split("::");
  if (halves.length > 2) throw new PrefixError(`Invalid IPv6 address: ${text}`);
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    throw new PrefixError(`Invalid IPv6 address: ${text}`);
  }
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) throw new PrefixError(`Invalid IPv6 address: ${text}`);
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

/** Parse an IPv4 or IPv6 address. */
export function parseAddress(text: string): { family: Family; value: bigint } {
  const trimmed = text.trim();
  return trimmed.includes(":") ? { family: 6, value: parseIPv6(trimmed) } : { family: 4, value: parseIPv4(trimmed) };
}

/** Format an address; IPv6 follows RFC 5952 (lowercase, longest zero run compressed). */
export function formatAddress(value: bigint, family: Family): string {
  if (family === 4) {
    return [24n, 16n, 8n, 0n].map(shift => ((value >> shift) & 255n).toString()).join(".");
  }
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((value >> BigInt(i * 16)) & 0xffffn));
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) { i++; continue; }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen && j - i >= 2) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  const hex = groups.map(g => g.toString(16));
  if (bestStart < 0) return hex.join(":");
  const left = hex.slice(0, bestStart).join(":");
  const right = hex.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

const hostMask = (family: Family, length: number): bigint => (1n << BigInt(bitsOf(family) - length)) - 1n;

/** Build a prefix, checking length and that no host bits are set. */
export function makePrefix(family: Family, network: bigint, length: number): Prefix {
  if (!Number.isInteger(length) || length < 0 || length > bitsOf(family)) {
    throw new PrefixError(`Invalid prefix length /${length} for IPv${family}`);
  }
  if (network < 0n || network > maxOf(family)) throw new PrefixError("Address out of range");
  if ((network & hostMask(family, length)) !== 0n) {
    throw new PrefixError(`${formatAddress(network, family)}/${length} has host bits set`);
  }
  return { family, network, length };
}

/**
 * Parse "10.1.0.0/16" or "2001:db8::/48".
 * With strict=false, host bits are cleared instead of rejected (useful for imported data that is reported, not trusted).
 */
export function parsePrefix(text: string, strict = true): Prefix {
  const [addr, len, extra] = text.trim().split("/");
  if (addr === undefined || len === undefined || extra !== undefined || !/^\d{1,3}$/.test(len)) {
    throw new PrefixError(`Invalid prefix: ${text}`);
  }
  const { family, value } = parseAddress(addr);
  const length = Number(len);
  if (length > bitsOf(family)) throw new PrefixError(`Invalid prefix length /${length} for IPv${family}`);
  const network = strict ? value : value & ~hostMask(family, length) & maxOf(family);
  return makePrefix(family, network, length);
}

export const formatPrefix = (p: Prefix): string => `${formatAddress(p.network, p.family)}/${p.length}`;

/** Number of addresses in the prefix. */
export const size = (p: Prefix): bigint => 1n << BigInt(bitsOf(p.family) - p.length);

export const lastAddress = (p: Prefix): bigint => p.network + size(p) - 1n;

/** Usable host count: IPv4 removes network and broadcast except /31 and /32 (RFC 3021); IPv6 counts every address. */
export function usableHosts(p: Prefix): bigint {
  if (p.family === 6) return size(p);
  if (p.length >= 31) return size(p);
  return size(p) - 2n;
}

export const contains = (outer: Prefix, inner: Prefix): boolean =>
  outer.family === inner.family && outer.length <= inner.length && inner.network >= outer.network && lastAddress(inner) <= lastAddress(outer);

export const overlaps = (a: Prefix, b: Prefix): boolean =>
  a.family === b.family && a.network <= lastAddress(b) && b.network <= lastAddress(a);

export const comparePrefixes = (a: Prefix, b: Prefix): number =>
  a.family !== b.family ? a.family - b.family : a.network < b.network ? -1 : a.network > b.network ? 1 : a.length - b.length;

/** Split a prefix into equal children of newLength (refuses more than `limit` children). */
export function split(p: Prefix, newLength: number, limit = 65536): Prefix[] {
  if (newLength < p.length || newLength > bitsOf(p.family)) throw new PrefixError(`Cannot split /${p.length} into /${newLength}`);
  const count = 1n << BigInt(newLength - p.length);
  if (count > BigInt(limit)) throw new PrefixError(`Split would create ${count} prefixes (limit ${limit})`);
  const step = 1n << BigInt(bitsOf(p.family) - newLength);
  const out: Prefix[] = [];
  for (let i = 0n; i < count; i++) out.push({ family: p.family, network: p.network + i * step, length: newLength });
  return out;
}

/** IPv4 details for a calculator row. */
export function ipv4Details(p: Prefix) {
  if (p.family !== 4) throw new PrefixError("IPv4 details requested for an IPv6 prefix");
  const mask = maxOf(4) ^ hostMask(4, p.length);
  const last = lastAddress(p);
  const pointToPoint = p.length >= 31;
  return {
    network: formatAddress(p.network, 4),
    mask: formatAddress(mask, 4),
    wildcard: formatAddress(hostMask(4, p.length), 4),
    firstHost: formatAddress(pointToPoint ? p.network : p.network + 1n, 4),
    lastHost: formatAddress(pointToPoint ? last : last - 1n, 4),
    broadcast: pointToPoint ? null : formatAddress(last, 4),
    usableHosts: Number(usableHosts(p))
  };
}

/** Largest aligned prefixes covering the inclusive range [start, end] (CIDR decomposition). */
export function rangeToPrefixes(family: Family, start: bigint, end: bigint): Prefix[] {
  const out: Prefix[] = [];
  const bits = bitsOf(family);
  let cur = start;
  while (cur <= end) {
    let length = bits;
    while (length > 0) {
      const candidate = length - 1;
      const blockSize = 1n << BigInt(bits - candidate);
      if ((cur & (blockSize - 1n)) !== 0n || cur + blockSize - 1n > end) break;
      length = candidate;
    }
    out.push({ family, network: cur, length });
    cur += 1n << BigInt(bits - length);
  }
  return out;
}

/** Free space inside a container, as maximal aligned prefixes, given used prefixes (any order, may overlap). */
export function freeBlocks(container: Prefix, used: readonly Prefix[]): Prefix[] {
  const inside = used
    .filter(u => overlaps(container, u))
    .map(u => ({ start: u.network < container.network ? container.network : u.network, end: lastAddress(u) > lastAddress(container) ? lastAddress(container) : lastAddress(u) }))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const free: Prefix[] = [];
  let cursor = container.network;
  for (const r of inside) {
    if (r.start > cursor) free.push(...rangeToPrefixes(container.family, cursor, r.start - 1n));
    if (r.end + 1n > cursor) cursor = r.end + 1n;
  }
  if (cursor <= lastAddress(container)) free.push(...rangeToPrefixes(container.family, cursor, lastAddress(container)));
  return free;
}
