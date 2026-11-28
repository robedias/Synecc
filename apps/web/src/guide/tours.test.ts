/** Every tour step points at a data-tour target that exists in the interface code (catalogue M25). */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TOURS } from "./tours";
import { chooseTour } from "./Assistant";

const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : []; });
const src = files(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")).map(f => readFileSync(f, "utf8")).join("\n");
const targets = new Set([...src.matchAll(/data-tour="([a-z0-9-]+)"/g)].map(m => m[1]!));

describe("tour scripts", () => {
  it("every target exists in the interface", () => {
    const missing = TOURS.flatMap(t => t.steps.filter(s => s.target && !targets.has(s.target) && !s.target.startsWith("field-")).map(s => `${t.id}: ${s.target}`));
    expect(missing).toEqual([]);
  });

  it("ids are unique and every tour has a screen and at least two steps", () => {
    expect(new Set(TOURS.map(t => t.id)).size).toBe(TOURS.length);
    for (const t of TOURS) { expect(t.steps.length, t.id).toBeGreaterThanOrEqual(2); expect(t.screens.length, t.id).toBeGreaterThan(0); }
  });
});

describe("assistant", () => {
  const base = { live: false, never: [] as string[], snoozed: new Set<string>(), done: [] as string[] };
  it("suggests the tour that explains the element clicked repeatedly", () => {
    expect(chooseTour("subnets", { kind: "rage", target: "export-csv" }, base)?.id).toBe("export");
  });
  it("prefers the list tour for an empty search and the record tour for an abandoned record", () => {
    expect(chooseTour("subnets", { kind: "empty-search" }, base)?.id).toBe("find-in-list");
    expect(chooseTour("subnets", { kind: "abandon" }, base)?.id).toBe("open-record");
  });
  it("respects 'don't suggest again', 'not now' and sign-in-only tours", () => {
    expect(chooseTour("subnets", { kind: "empty-search" }, { ...base, never: ["find-in-list"] })?.id).toBe("search-data");
    expect(chooseTour("sites", { kind: "help" }, base)?.id).not.toBe("sites");
    expect(chooseTour("sites", { kind: "help" }, { ...base, live: true })?.id).toBe("sites");
    expect(chooseTour("subnets", { kind: "hesitation" }, { ...base, done: TOURS.map(t => t.id) })).toBeUndefined();
  });
});
