/**
 * Best-fit subnet planner for IPv4 and IPv6 (catalogue M11.1).
 * Requests are served largest first (VLSM). Each request takes the smallest free aligned block that fits,
 * carving from its start, so free space stays as contiguous as possible (buddy-style allocation).
 * IPv6 requests can be rounded to nibble boundaries (multiples of 4 bits) so reverse zones stay clean.
 */
import { bitsOf, type Family, formatPrefix, freeBlocks, overlaps, type Prefix, PrefixError, size, split } from "./prefix.js";

export interface PlanRequest {
  /** Label shown in the plan, for example "Users" or "Voice". */
  name: string;
  /** Hosts needed (IPv4) - converted to the smallest prefix that fits. */
  hosts?: number;
  /** Explicit prefix length, used as-is (wins over hosts). */
  length?: number;
}

export interface PlannedSubnet {
  name: string;
  prefix: Prefix;
  cidr: string;
  requestedHosts: number | null;
}

export interface PlanResult {
  allocations: PlannedSubnet[];
  unallocated: { name: string; reason: string }[];
  remainingFree: Prefix[];
}

export interface PlanOptions {
  /** Round IPv6 lengths down to a multiple of 4 (larger block, nibble aligned). Default true for IPv6. */
  nibbleAlign?: boolean;
}

/** Smallest prefix length whose usable IPv4 hosts cover the request (network and broadcast reserved). */
export function lengthForHosts(hosts: number, family: Family): number {
  if (!Number.isInteger(hosts) || hosts < 1) throw new PrefixError(`Host count must be a positive integer, got ${hosts}`);
  if (family === 6) return 64;
  if (hosts === 1) return 32;
  if (hosts === 2) return 31;
  for (let length = 30; length >= 0; length--) {
    if (2 ** (32 - length) - 2 >= hosts) return length;
  }
  throw new PrefixError(`No IPv4 prefix can hold ${hosts} hosts`);
}

function requestLength(req: PlanRequest, family: Family, nibble: boolean): number {
  let length = req.length ?? lengthForHosts(req.hosts ?? 0, family);
  if (length < 0 || length > bitsOf(family)) throw new PrefixError(`Invalid length /${length} for "${req.name}"`);
  if (family === 6 && nibble) length = Math.floor(length / 4) * 4;
  return length;
}

/** Plan the requests inside `container`, avoiding everything in `used`. Pure function: inputs are not modified. */
export function planSubnets(container: Prefix, used: readonly Prefix[], requests: readonly PlanRequest[], options: PlanOptions = {}): PlanResult {
  const nibble = options.nibbleAlign ?? container.family === 6;
  const sized = requests.map((req, index) => ({ req, index, length: requestLength(req, container.family, nibble) }));
  sized.sort((a, b) => a.length - b.length || a.index - b.index);

  let free = freeBlocks(container, used);
  const allocations: PlannedSubnet[] = [];
  const unallocated: { name: string; reason: string }[] = [];

  for (const { req, length } of sized) {
    if (length < container.length) {
      unallocated.push({ name: req.name, reason: `Needs a /${length}, larger than the container ${formatPrefix(container)}` });
      continue;
    }
    // Smallest free block that can hold the request; ties go to the lowest address.
    const candidates = free.filter(b => b.length <= length).sort((a, b) => b.length - a.length || (a.network < b.network ? -1 : 1));
    const block = candidates[0];
    if (!block) {
      unallocated.push({ name: req.name, reason: `No free /${length} left in ${formatPrefix(container)}` });
      continue;
    }
    const chosen: Prefix = { family: container.family, network: block.network, length };
    allocations.push({ name: req.name, prefix: chosen, cidr: formatPrefix(chosen), requestedHosts: req.hosts ?? null });
    // Replace the block by what remains of it.
    free = free.filter(b => b !== block).concat(freeBlocks(block, [chosen]));
  }

  allocations.sort((a, b) => (a.prefix.network < b.prefix.network ? -1 : 1));
  return { allocations, unallocated, remainingFree: free.sort((a, b) => (a.network < b.network ? -1 : 1)) };
}

/** Check a finished plan: no overlaps between planned subnets or with used space. */
export function validatePlan(planned: readonly Prefix[], used: readonly Prefix[]): string[] {
  const problems: string[] = [];
  planned.forEach((p, i) => {
    planned.slice(i + 1).forEach(q => { if (overlaps(p, q)) problems.push(`${formatPrefix(p)} overlaps ${formatPrefix(q)}`); });
    used.forEach(u => { if (overlaps(p, u)) problems.push(`${formatPrefix(p)} overlaps existing ${formatPrefix(u)}`); });
  });
  return problems;
}

/** Divide (Visual Subnet Calculator style): one level down. */
export const divide = (p: Prefix): Prefix[] => split(p, p.length + 1);

/** Total addresses in a list of prefixes. */
export const totalSize = (list: readonly Prefix[]): bigint => list.reduce((sum, p) => sum + size(p), 0n);
