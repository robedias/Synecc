import { describe, expect, it } from "vitest";
import { contains, formatAddress, formatPrefix, freeBlocks, ipv4Details, overlaps, parseAddress, parsePrefix, PrefixError, rangeToPrefixes, size, split, usableHosts } from "./prefix.js";

describe("addresses", () => {
  it("parses and formats IPv4", () => {
    const a = parseAddress("10.20.30.40");
    expect(a.family).toBe(4);
    expect(formatAddress(a.value, 4)).toBe("10.20.30.40");
  });
  it("rejects malformed IPv4", () => {
    for (const bad of ["10.1.1", "256.1.1.1", "01.1.1.1", "a.b.c.d"]) expect(() => parseAddress(bad)).toThrow(PrefixError);
  });
  it("parses IPv6 and formats it per RFC 5952", () => {
    expect(formatAddress(parseAddress("2001:0DB8:0000:0000:0000:0000:0000:0001").value, 6)).toBe("2001:db8::1");
    expect(formatAddress(parseAddress("::").value, 6)).toBe("::");
    expect(formatAddress(parseAddress("2001:db8:0:1:0:0:0:1").value, 6)).toBe("2001:db8:0:1::1");
    expect(formatAddress(parseAddress("fe80::1:0:0:1").value, 6)).toBe("fe80::1:0:0:1");
  });
  it("rejects malformed IPv6", () => {
    for (const bad of ["2001:db8::1::2", "2001:db8:g::1", "1:2:3:4:5:6:7", ":::1"]) expect(() => parseAddress(bad)).toThrow(PrefixError);
  });
});

describe("prefixes", () => {
  it("rejects host bits in strict mode and clears them otherwise", () => {
    expect(() => parsePrefix("10.1.1.1/24")).toThrow(/host bits/);
    expect(formatPrefix(parsePrefix("10.1.1.1/24", false))).toBe("10.1.1.0/24");
  });
  it("computes sizes and usable hosts", () => {
    expect(size(parsePrefix("10.0.0.0/24"))).toBe(256n);
    expect(usableHosts(parsePrefix("10.0.0.0/24"))).toBe(254n);
    expect(usableHosts(parsePrefix("10.0.0.0/31"))).toBe(2n);
    expect(usableHosts(parsePrefix("10.0.0.1/32"))).toBe(1n);
    expect(size(parsePrefix("2001:db8::/64"))).toBe(2n ** 64n);
  });
  it("gives calculator details", () => {
    expect(ipv4Details(parsePrefix("192.168.10.0/26"))).toEqual({
      network: "192.168.10.0", mask: "255.255.255.192", wildcard: "0.0.0.63",
      firstHost: "192.168.10.1", lastHost: "192.168.10.62", broadcast: "192.168.10.63", usableHosts: 62
    });
  });
  it("checks containment and overlap across families", () => {
    const big = parsePrefix("10.0.0.0/8");
    expect(contains(big, parsePrefix("10.20.0.0/16"))).toBe(true);
    expect(contains(parsePrefix("10.20.0.0/16"), big)).toBe(false);
    expect(overlaps(parsePrefix("10.0.0.0/23"), parsePrefix("10.0.1.0/24"))).toBe(true);
    expect(overlaps(parsePrefix("10.0.0.0/24"), parsePrefix("10.0.1.0/24"))).toBe(false);
    expect(overlaps(parsePrefix("10.0.0.0/8"), parsePrefix("2001:db8::/32"))).toBe(false);
  });
  it("splits and limits the number of children", () => {
    expect(split(parsePrefix("10.0.0.0/22"), 24).map(formatPrefix)).toEqual(["10.0.0.0/24", "10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"]);
    expect(() => split(parsePrefix("2001:db8::/32"), 64)).toThrow(/limit/);
  });
  it("decomposes ranges into aligned prefixes", () => {
    const r = rangeToPrefixes(4, parseAddress("10.0.0.1").value, parseAddress("10.0.0.6").value).map(formatPrefix);
    expect(r).toEqual(["10.0.0.1/32", "10.0.0.2/31", "10.0.0.4/31", "10.0.0.6/32"]);
  });
  it("finds free space around used subnets", () => {
    const container = parsePrefix("10.10.0.0/22");
    const used = [parsePrefix("10.10.1.0/24"), parsePrefix("10.10.2.0/25")];
    expect(freeBlocks(container, used).map(formatPrefix)).toEqual(["10.10.0.0/24", "10.10.2.128/25", "10.10.3.0/24"]);
  });
});
