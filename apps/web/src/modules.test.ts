/** Every screen in the navigation must point to a real submodule of the module catalogue (single source of truth). */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTEXTS } from "./modules";

interface Catalog { modules: { submodules: { id: string }[] }[] }

const catalog = JSON.parse(readFileSync(new URL("../../../docs/catalog/synecc-catalog.json", import.meta.url), "utf8")) as Catalog;
const known = new Set(catalog.modules.flatMap(m => m.submodules.map(s => s.id)));

describe("navigation and catalogue", () => {
  const items = CONTEXTS.flatMap(c => c.groups.flatMap(g => g.items));

  it("screen ids are unique", () => {
    expect(new Set(items.map(i => i.id)).size).toBe(items.length);
  });

  it("every screen links to an existing catalogue submodule", () => {
    expect(items.filter(i => !i.catalog || !known.has(i.catalog)).map(i => `${i.id} -> ${i.catalog}`)).toEqual([]);
  });
});
