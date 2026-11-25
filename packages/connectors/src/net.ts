/** Address helpers shared by importers. */
import { formatAddress, formatPrefix, makePrefix, parseAddress, parsePrefix, type Family } from "@synecc/ddi-model";

/** 255.255.254.0 -> 23; throws on a non-contiguous mask. */
export function maskToLength(mask: string): number {
  const { family, value } = parseAddress(mask);
  if (family !== 4) throw new Error(`Not an IPv4 mask: ${mask}`);
  const bits = value.toString(2).padStart(32, "0");
  const len = bits.indexOf("0") === -1 ? 32 : bits.indexOf("0");
  if (bits.slice(len).includes("1")) throw new Error(`Non-contiguous mask: ${mask}`);
  return len;
}

/** Canonical address text (RFC 5952 for IPv6, no leading zeros). */
export function canonicalIp(text: string): string {
  const { family, value } = parseAddress(text.trim());
  return formatAddress(value, family);
}

/**
 * Canonical prefix from "a.b.c.d/len" or address + mask/length. Returns the prefix and whether host bits had to be
 * cleared (that is reported as a warning, never fixed silently).
 */
export function canonicalPrefix(address: string, lengthOrMask?: string): { cidr: string; hostBitsCleared: boolean } {
  const text = lengthOrMask === undefined ? address.trim() : `${address.trim()}/${/^\d+$/.test(lengthOrMask.trim()) ? lengthOrMask.trim() : maskToLength(lengthOrMask)}`;
  try {
    return { cidr: formatPrefix(parsePrefix(text, true)), hostBitsCleared: false };
  } catch {
    const loose = parsePrefix(text, false);
    return { cidr: formatPrefix(makePrefix(loose.family as Family, loose.network, loose.length)), hostBitsCleared: true };
  }
}

/** 00-0B-85-17-78-70 / 000b.8517.7870 / 00:0b:85:17:78:70 -> 00:0b:85:17:78:70; undefined when not a MAC. */
export function normalizeMac(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const hex = text.toLowerCase().replace(/[^0-9a-f]/g, "");
  if (hex.length !== 12) return undefined;
  return hex.match(/../g)!.join(":");
}

export const lowerName = (n: string): string => n.trim().toLowerCase().replace(/\.$/, "");
