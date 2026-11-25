/** State-freeze tests for the shell and CRUD engine logic (catalogue M01.1, M01.4). */
import { describe, expect, it } from "vitest";
import { applyQuery, emptyQuery, filterRows, nextSort, sortRows, toCsv, type GridQuery } from "./grid";
import { isDirty, normalize, validate } from "./form";
import { breadcrumbs, pushRecent, screenCommands, searchCommands, toggleFavorite, type ModuleContext } from "./nav";
import type { FieldDef, Row } from "./types";

const fields: FieldDef[] = [
  { key: "network", label: "Network", type: "cidr", filter: "text" },
  { key: "name", label: "Name", type: "text", filter: "text" },
  { key: "site", label: "Site", type: "select", options: ["London", "Sao Paulo"], filter: "select" },
  { key: "util", label: "Utilisation", type: "number", filter: "range" },
  { key: "seen", label: "Last seen", type: "date", filter: "date" }
];

const rows: Row[] = [
  { id: "a", network: "10.40.10.0/24", name: "Users LDN", site: "London", util: 81, seen: "2026-11-20" },
  { id: "b", network: "10.40.2.0/23", name: "Wi-Fi LDN", site: "London", util: 35, seen: "2026-11-01" },
  { id: "c", network: "10.9.0.0/16", name: "Users SP", site: "Sao Paulo", util: 92, seen: "2026-10-15" },
  { id: "d", network: "2001:db8:101::/48", name: "Site A v6", site: "Sao Paulo", util: 1, seen: "" }
];

describe("grid query engine", () => {
  it("quick search needs every word, across all fields", () => {
    expect(filterRows(rows, fields, { search: "users london", columnFilters: {}, advanced: [] }).map(r => r.id)).toEqual(["a"]);
  });

  it("column filters and advanced filters combine with AND", () => {
    const out = filterRows(rows, fields, {
      search: "",
      columnFilters: { name: "users" },
      advanced: [{ key: "util", op: "between", from: "80", to: "" }, { key: "site", op: "eq", value: "Sao Paulo" }]
    });
    expect(out.map(r => r.id)).toEqual(["c"]);
  });

  it("date range excludes rows with no date", () => {
    const out = filterRows(rows, fields, { search: "", columnFilters: {}, advanced: [{ key: "seen", op: "between", from: "2026-11-01", to: "2026-11-30" }] });
    expect(out.map(r => r.id)).toEqual(["a", "b"]);
  });

  it("sorts CIDR by address family, then numerically by network", () => {
    expect(sortRows(rows, fields, { key: "network", dir: "asc" }).map(r => r.network))
      .toEqual(["10.9.0.0/16", "10.40.2.0/23", "10.40.10.0/24", "2001:db8:101::/48"]);
  });

  it("sorts numbers numerically and puts empty values last", () => {
    expect(sortRows(rows, fields, { key: "util", dir: "desc" }).map(r => r.id)).toEqual(["c", "a", "b", "d"]);
    expect(sortRows(rows, fields, { key: "seen", dir: "asc" }).map(r => r.id)).toEqual(["c", "b", "a", "d"]);
  });

  it("header click cycles none -> asc -> desc -> none", () => {
    const s1 = nextSort(undefined, "name");
    const s2 = nextSort(s1, "name");
    expect([s1, s2, nextSort(s2, "name")]).toEqual([{ key: "name", dir: "asc" }, { key: "name", dir: "desc" }, undefined]);
  });

  it("pages and clamps an out-of-range page", () => {
    const many: Row[] = Array.from({ length: 23 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}` }));
    const q: GridQuery = { ...emptyQuery(10), page: 9 };
    const res = applyQuery(many, fields, q);
    expect([res.total, res.pageCount, res.page, res.pageRows.length]).toEqual([23, 3, 3, 3]);
    expect(res.all).toHaveLength(23);
  });

  it("CSV export quotes values and neutralises formula injection", () => {
    const csv = toCsv([{ id: "x", name: '=HYPERLINK("http://evil")', site: "London, UK" }], fields.slice(1, 3));
    expect(csv).toBe('Name,Site\r\n"\'=HYPERLINK(""http://evil"")","London, UK"\r\n');
  });
});

describe("record form", () => {
  const formFields: FieldDef[] = [
    { key: "name", label: "Name", type: "text", required: true },
    { key: "email", label: "Email", type: "email" },
    { key: "network", label: "Network", type: "cidr" },
    { key: "vlan", label: "VLAN", type: "number" },
    { key: "status", label: "Status", type: "select", options: ["Active", "Inactive"] }
  ];

  it("reports required, email, prefix, number and list errors", () => {
    const errors = validate(formFields, { name: " ", email: "nope", network: "10.0.0.1/24", vlan: "x", status: "Gone" });
    expect(Object.keys(errors).sort()).toEqual(["email", "name", "network", "status", "vlan"]);
  });

  it("accepts valid values and normalises numbers", () => {
    const v = { name: " Core ", email: "a@b.co", network: "10.0.0.0/24", vlan: "120", status: "Active" };
    expect(validate(formFields, v)).toEqual({});
    expect(normalize(formFields, v)).toEqual({ name: "Core", email: "a@b.co", network: "10.0.0.0/24", vlan: 120, status: "Active" });
  });

  it("detects unsaved changes, ignoring whitespace and number/string differences", () => {
    expect(isDirty(formFields, { name: "Core", vlan: 120 }, { name: "Core ", vlan: "120" })).toBe(false);
    expect(isDirty(formFields, { name: "Core" }, { name: "Core 2" })).toBe(true);
  });
});

describe("navigation", () => {
  const contexts: ModuleContext[] = [{
    id: "gov", label: "Governance", icon: "users", description: "",
    groups: [{ id: "dir", label: "Directory", icon: "users", items: [{ id: "customers", label: "Customers", catalog: "M03.1" }, { id: "teams", label: "Teams", keywords: ["groups"] }] }]
  }, {
    id: "ddi", label: "DDI Operations", icon: "network", description: "",
    groups: [{ id: "ipam", label: "IPAM", icon: "network", items: [{ id: "subnets", label: "Subnets", keywords: ["networks", "cidr"] }] }]
  }];

  it("builds breadcrumbs, with the open record last", () => {
    expect(breadcrumbs(contexts, "teams", "NOC")).toEqual(["Governance", "Directory", "Teams", "NOC"]);
    expect(breadcrumbs(contexts, "missing")).toEqual([]);
  });

  it("favorites toggle and stop at the limit", () => {
    expect(toggleFavorite(["a", "b"], "a")).toEqual({ favorites: ["b"], full: false });
    expect(toggleFavorite(["a", "b", "c"], "d", 3)).toEqual({ favorites: ["a", "b", "c"], full: true });
  });

  it("recents keep the newest first without duplicates", () => {
    expect(pushRecent(["a", "b", "c"], "b", 3)).toEqual(["b", "a", "c"]);
    expect(pushRecent(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
  });

  it("command search matches keywords and ranks label prefixes first", () => {
    const cmds = screenCommands(contexts);
    expect(searchCommands(cmds, "cidr").map(c => c.id)).toEqual(["subnets"]);
    expect(searchCommands(cmds, "gov").map(c => c.id)).toEqual(["customers", "teams"]);
    expect(searchCommands(cmds, "te").map(c => c.id)[0]).toBe("teams");
  });
});
