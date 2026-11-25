/** In-app help (M20.2): every screen has help text from the catalogue, and the search finds topics by any word. */
import { describe, expect, it } from "vitest";
import catalog from "../../../../docs/catalog/synecc-catalog.json";
import { CONTEXTS } from "../modules";
import { searchHelp } from "./Help";

describe("in-app help", () => {
  it("every screen links to a catalogue topic with help text", () => {
    const help = new Map(catalog.modules.flatMap(m => m.submodules.map(s => [s.id, s.help] as const)));
    const missing = CONTEXTS.flatMap(c => c.groups.flatMap(g => g.items)).filter(i => !i.catalog || !(help.get(i.catalog) ?? "").trim()).map(i => i.id);
    expect(missing).toEqual([]);
  });

  it("search needs every word and looks in names, help and functions", () => {
    expect(searchHelp("overlaps conflicts").map(t => t.id)).toContain("M05.4");
    expect(searchHelp("capacity company").map(t => t.id)).toContain("M24.2");
    expect(searchHelp("zzzz-not-a-topic")).toEqual([]);
  });
});
