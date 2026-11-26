/**
 * Governance screens backed by the API (M03.1-M03.3, M16.2). Converts API records to grid rows (names instead of ids)
 * and form values back to API bodies. Option lists come from the records the signed-in person can see.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CrudOps } from "../crud/CrudPage";
import type { Values } from "../engine/form";
import type { EntityDef, Row } from "../engine/types";
import type { ApiClient } from "./api";

export interface ApiCustomer { id: string; code: string | null; name: string; status: string; platforms: string; ownerTeamId: string | null; ownerTeamName: string | null; createdAt: string; utilWarn: number; utilCrit: number }
export interface ApiTeam { id: string; name: string; description: string; status: string; members: number }
export interface ApiPerson { id: string; email: string; displayName: string; homeCustomerId: string | null; homeCustomerName: string | null; kind: "systal" | "customer"; isPlatformAdmin: boolean; timeZone: string; palette: string; status: string; signedInOnce: boolean; defaultCustomerId?: string | null; startScreen?: string | null }
export interface ApiGrant { id: string; customerId: string; customerName: string | null; subjectPersonId: string | null; subjectTeamId: string | null; subjectName: string | null; subjectKind: "person" | "team"; role: string; modules: string[]; validFrom: string; validTo: string | null; active: boolean }
export interface ApiAudit { id: string; at: string; action: string; entity: string; entityId: string; actorName: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }
export interface Me { person: ApiPerson; grants: ApiGrant[] }

export const MODULES = ["dns", "dhcp", "ipam", "devices", "audit", "planning", "reports", "alerts", "security", "logs", "tickets"];
export const MODULE_LABELS: Record<string, string> = { dns: "DNS", dhcp: "DHCP", ipam: "IPAM", devices: "Devices", audit: "Audit", planning: "Planning", reports: "Reports",
  alerts: "Alerts", security: "Security", logs: "Logs", tickets: "Tickets" };
export const ROLES: Record<string, string> = { viewer: "Viewer", operator: "Operator", auditor: "Auditor", customer_admin: "Customer admin" };
const ZONES = ["Etc/GMT", "Europe/London", "Europe/Lisbon", "America/Sao_Paulo", "America/New_York", "Asia/Singapore", "Asia/Kolkata", "Australia/Sydney"];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const low = (v: unknown) => String(v ?? "").toLowerCase();
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const day = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : "");
const byName = <T extends { id: string }>(list: readonly T[], label: (t: T) => string, value: unknown) => list.find(t => label(t) === str(value))?.id ?? null;
const subjectLabel = (kind: "team" | "person", name: string) => `${kind === "team" ? "Team" : "Person"}: ${name}`;

const ACTIONS: Record<string, string> = { insert: "Insert", update: "Update", delete: "Delete", sign_in: "Sign in", sign_out: "Sign out" };

export interface GovernanceData {
  customers: ApiCustomer[];
  teams: ApiTeam[];
  people: ApiPerson[];
  grants: ApiGrant[];
  audit: ApiAudit[];
}

export function useGovernance(api: ApiClient | undefined, isAdmin: boolean) {
  const [data, setData] = useState<GovernanceData>({ customers: [], teams: [], people: [], grants: [], audit: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();

  const reload = useCallback(async () => {
    if (!api) { setLoading(false); return; }
    setLoading(true);
    try {
      const [customers, teams, people, grants, audit] = await Promise.all([
        api.get<{ items: ApiCustomer[] }>("/customers"),
        api.get<{ items: ApiTeam[] }>("/teams"),
        api.get<{ items: ApiPerson[] }>("/people"),
        api.get<{ items: ApiGrant[] }>("/grants"),
        isAdmin ? api.get<{ items: ApiAudit[] }>("/audit?limit=500") : Promise.resolve({ items: [] as ApiAudit[] })
      ]);
      setData({ customers: customers.items, teams: teams.items, people: people.items, grants: grants.items, audit: audit.items });
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load governance data");
    } finally {
      setLoading(false);
    }
  }, [api, isAdmin]);

  useEffect(() => { void reload(); }, [reload]);

  const screens = useMemo(() => (api ? buildScreens(api, data, reload) : undefined), [api, data, reload]);
  return { data, loading, error, reload, screens };
}

export interface LiveScreen { entity: EntityDef; rows: Row[]; ops?: CrudOps; description: string }

function buildScreens(api: ApiClient, d: GovernanceData, reload: () => Promise<void>): Record<string, LiveScreen> {
  const after = async <T>(p: Promise<T>): Promise<T> => { const r = await p; await reload(); return r; };
  const removeAll = (path: string) => async (ids: readonly string[]) => { for (const id of ids) await api.del(`${path}/${id}`); await reload(); };

  /* ---------- Customers ---------- */
  const customerRow = (c: ApiCustomer): Row => ({ id: c.id, code: c.code ?? undefined, name: c.name, status: cap(c.status), platforms: c.platforms, team: c.ownerTeamName ?? undefined, since: day(c.createdAt), utilWarn: c.utilWarn, utilCrit: c.utilCrit });
  const customerBody = (v: Values) => ({ code: str(v.code) || null, name: str(v.name), status: low(v.status), platforms: str(v.platforms), ownerTeamId: byName(d.teams, t => t.name, v.team),
    utilWarn: Number(v.utilWarn) || 80, utilCrit: Number(v.utilCrit) || 95 });
  const customers: LiveScreen = {
    description: "Every object in SyNECC belongs to one customer. Stored in the SyNECC database and protected by row-level security.",
    rows: d.customers.map(customerRow),
    entity: {
      id: "customers", singular: "customer", plural: "customers", statusField: "status",
      fields: [
        { key: "code", label: "Code", type: "text", mono: true, filter: "text", help: "2 to 16 letters, digits or dashes, for example CTSO." },
        { key: "name", label: "Name", type: "text", required: true, filter: "text" },
        { key: "status", label: "Status", type: "select", options: ["Onboarding", "Active", "Suspended"], required: true, filter: "select" },
        { key: "platforms", label: "Platforms", type: "text", filter: "text" },
        { key: "team", label: "Owning team", type: "select", options: d.teams.map(t => t.name), filter: "select" },
        { key: "utilWarn", label: "Utilisation warning %", type: "number", unit: "%", inGrid: false, help: "Subnets and DHCP ranges at or above this share in use raise a warning (default 80)." },
        { key: "utilCrit", label: "Utilisation critical %", type: "number", unit: "%", inGrid: false, help: "At or above this share they are full and critical (default 95). Must be higher than the warning." },
        { key: "since", label: "Customer since", type: "date", filter: "date", readOnly: true }
      ],
      titleOf: r => str(r.name) || "New customer",
      impactOf: rows => `${rows.map(r => str(r.name)).join(", ")} and every access grant to ${rows.length > 1 ? "them" : "it"} will be deleted. The deletion is recorded in the audit log.`,
      blank: () => ({ code: "", name: "", status: "Onboarding", platforms: "", team: undefined, utilWarn: 80, utilCrit: 95, since: undefined })
    },
    ops: {
      create: async v => customerRow(await after(api.post<ApiCustomer>("/customers", customerBody(v)))),
      update: async (id, v) => customerRow(await after(api.put<ApiCustomer>(`/customers/${id}`, customerBody(v)))),
      remove: removeAll("/customers"),
      setStatus: async (ids, status) => {
        for (const id of ids) { const c = d.customers.find(x => x.id === id); if (c) await api.put(`/customers/${id}`, { ...customerBody(customerRow(c)), status: low(status) }); }
        await reload();
      }
    }
  };

  /* ---------- Teams ---------- */
  const teamRow = (t: ApiTeam): Row => ({ id: t.id, name: t.name, description: t.description, status: cap(t.status), members: t.members });
  const teamBody = (v: Values) => ({ name: str(v.name), description: str(v.description), status: low(v.status) });
  const teams: LiveScreen = {
    description: "Systal teams. Grant a team access to a customer and modules once, and every member inherits it.",
    rows: d.teams.map(teamRow),
    entity: {
      id: "teams", singular: "team", plural: "teams", statusField: "status",
      fields: [
        { key: "name", label: "Name", type: "text", required: true, filter: "text" },
        { key: "members", label: "Members", type: "number", filter: "range", readOnly: true },
        { key: "status", label: "Status", type: "select", options: ["Active", "Inactive"], required: true, filter: "select" },
        { key: "description", label: "Description", type: "textarea", inGrid: false }
      ],
      titleOf: r => str(r.name) || "New team",
      impactOf: rows => `Members of ${rows.map(r => str(r.name)).join(", ")} lose every customer they reach only through ${rows.length > 1 ? "these teams" : "this team"}. Grants to the team are deleted too.`,
      blank: () => ({ name: "", members: undefined, status: "Active", description: "" })
    },
    ops: {
      create: async v => teamRow(await after(api.post<ApiTeam>("/teams", teamBody(v)))),
      update: async (id, v) => teamRow(await after(api.put<ApiTeam>(`/teams/${id}`, teamBody(v)))),
      remove: removeAll("/teams"),
      setStatus: async (ids, status) => {
        for (const id of ids) { const t = d.teams.find(x => x.id === id); if (t) await api.put(`/teams/${id}`, { ...teamBody(teamRow(t)), status: low(status) }); }
        await reload();
      }
    }
  };

  /* ---------- People ---------- */
  const personRow = (p: ApiPerson): Row => ({
    id: p.id, name: p.displayName, email: p.email, kind: p.kind === "customer" ? "Customer staff" : "Systal staff",
    customer: p.homeCustomerName ?? undefined, admin: p.isPlatformAdmin ? "Yes" : "No", timeZone: p.timeZone,
    status: cap(p.status), signedIn: p.signedInOnce ? "Yes" : "Not yet"
  });
  const personBody = (v: Values) => ({
    email: str(v.email), displayName: str(v.name), homeCustomerId: byName(d.customers, c => c.name, v.customer),
    isPlatformAdmin: v.admin === "Yes", timeZone: str(v.timeZone) || "Etc/GMT", status: low(v.status)
  });
  const people: LiveScreen = {
    description: "Systal and customer staff. Add someone here before their first sign-in; the link to their Keycloak account is made when they sign in with the same verified email.",
    rows: d.people.map(personRow),
    entity: {
      id: "people", singular: "person", plural: "people", statusField: "status",
      fields: [
        { key: "name", label: "Name", type: "text", required: true, filter: "text" },
        { key: "email", label: "Email", type: "email", required: true, filter: "text", mono: true },
        { key: "customer", label: "Home customer", type: "select", options: d.customers.map(c => c.name), filter: "select", help: "Leave empty for Systal staff. Customer staff only ever see their own customer." },
        { key: "kind", label: "Type", type: "text", filter: "select", readOnly: true },
        { key: "admin", label: "Platform administrator", type: "select", options: ["No", "Yes"], required: true, filter: "select", help: "Administrators manage governance. They still need a grant to see a customer's DNS, DHCP or IPAM." },
        { key: "timeZone", label: "Time zone", type: "select", options: ZONES, inGrid: false },
        { key: "status", label: "Status", type: "select", options: ["Active", "Disabled"], required: true, filter: "select" },
        { key: "signedIn", label: "Signed in", type: "text", filter: "select", readOnly: true }
      ],
      titleOf: r => str(r.name) || "New person",
      impactOf: rows => `${rows.map(r => str(r.name)).join(", ")} lose access to SyNECC and their direct grants are deleted. Their Keycloak sign-in stays until an administrator removes it there.`,
      blank: () => ({ name: "", email: "", customer: undefined, kind: undefined, admin: "No", timeZone: "Etc/GMT", status: "Active", signedIn: undefined })
    },
    ops: {
      create: async v => personRow(await after(api.post<ApiPerson>("/people", personBody(v)))),
      update: async (id, v) => personRow(await after(api.put<ApiPerson>(`/people/${id}`, personBody(v)))),
      remove: removeAll("/people"),
      setStatus: async (ids, status) => {
        for (const id of ids) { const p = d.people.find(x => x.id === id); if (p) await api.put(`/people/${id}`, { ...personBody(personRow(p)), status: low(status) }); }
        await reload();
      }
    }
  };

  /* ---------- Access grants ---------- */
  const subjects = [...d.teams.map(t => subjectLabel("team", t.name)), ...d.people.map(p => subjectLabel("person", p.email))];
  const grantRow = (g: ApiGrant): Row => {
    const person = d.people.find(p => p.id === g.subjectPersonId);
    return {
      id: g.id, subject: subjectLabel(g.subjectKind, g.subjectKind === "person" ? person?.email ?? g.subjectName ?? "" : g.subjectName ?? ""),
      customer: g.customerName ?? undefined, modules: g.modules.join(", "), role: ROLES[g.role] ?? g.role,
      validFrom: day(g.validFrom), validTo: day(g.validTo), active: g.active ? "Active" : "Inactive"
    };
  };
  const grantBody = (v: Values) => {
    const s = str(v.subject);
    const team = s.startsWith("Team: ") ? byName(d.teams, t => t.name, s.slice(6)) : null;
    const person = s.startsWith("Person: ") ? byName(d.people, p => p.email, s.slice(8)) : null;
    const modules = str(v.modules).toLowerCase().split(/[\s,;]+/).filter(Boolean);
    const unknown = modules.filter(m => !MODULES.includes(m));
    if (unknown.length) throw new Error(`Unknown module: ${unknown.join(", ")}. Use ${MODULES.join(", ")}.`);
    return {
      customerId: byName(d.customers, c => c.name, v.customer), subjectTeamId: team, subjectPersonId: person,
      role: Object.entries(ROLES).find(([, label]) => label === v.role)?.[0] ?? "viewer", modules,
      validFrom: str(v.validFrom) || undefined, validTo: str(v.validTo) || null
    };
  };
  const grants: LiveScreen = {
    description: "Who can see which customer and which modules, with what role and for how long. Changes apply on the person's next request.",
    rows: d.grants.map(grantRow),
    entity: {
      id: "grants", singular: "access grant", plural: "access grants",
      fields: [
        { key: "subject", label: "Team or person", type: "select", options: subjects, required: true, filter: "text" },
        { key: "customer", label: "Customer", type: "select", options: d.customers.map(c => c.name), required: true, filter: "select" },
        { key: "modules", label: "Modules", type: "multiselect", options: MODULES, optionLabels: MODULE_LABELS, required: true, filter: "text", help: "Tick every module this team or person may see for the customer." },
        { key: "role", label: "Role", type: "select", options: Object.values(ROLES), required: true, filter: "select" },
        { key: "validFrom", label: "Valid from", type: "date", filter: "date", help: "Empty means from now." },
        { key: "validTo", label: "Valid to", type: "date", filter: "date", help: "Empty means no end date." },
        { key: "active", label: "State", type: "text", filter: "select", readOnly: true }
      ],
      titleOf: r => (r.subject ? `${str(r.subject).replace(/^(Team|Person): /, "")} on ${str(r.customer)}` : "New access grant"),
      impactOf: rows => `${rows.length} grant${rows.length > 1 ? "s" : ""} will be revoked. Affected people lose that access on their next request.`,
      blank: () => ({ subject: undefined, customer: undefined, modules: "dns, dhcp, ipam", role: "Viewer", validFrom: "", validTo: "", active: undefined })
    },
    ops: {
      create: async v => grantRow(await after(api.post<ApiGrant>("/grants", grantBody(v)))),
      update: async (id, v) => grantRow(await after(api.put<ApiGrant>(`/grants/${id}`, grantBody(v)))),
      remove: removeAll("/grants")
    }
  };

  /* ---------- Audit (read-only) ---------- */
  const changed = (a: ApiAudit) => {
    if (a.action !== "update" || !a.before || !a.after) return "";
    return Object.keys(a.after).filter(k => !["updated_at"].includes(k) && JSON.stringify(a.before?.[k]) !== JSON.stringify(a.after?.[k])).join(", ");
  };
  const label = (a: ApiAudit) => a.entity === "session" ? str((a.after?.["person"] as { email?: string } | undefined)?.email ?? a.entityId) : str((a.after ?? a.before)?.["name"] ?? (a.after ?? a.before)?.["display_name"] ?? (a.after ?? a.before)?.["email"] ?? a.entityId);
  const audit: LiveScreen = {
    description: "Every change to governance records, and every sign-in and sign-out, with who and when. Append-only: nobody can edit or delete it.",
    rows: d.audit.map(a => ({ id: a.id, at: a.at.replace("T", " ").slice(0, 19), actor: a.actorName ?? "System", action: ACTIONS[a.action] ?? cap(a.action), entity: a.entity.replace("_", " "), record: label(a), fields: changed(a) })),
    entity: {
      id: "audit", singular: "audit event", plural: "audit events", readOnly: true,
      readOnlyReason: "The audit trail is append-only: nobody can change or delete an event.",
      fields: [
        { key: "at", label: "When (UTC)", type: "text", mono: true, filter: "text" },
        { key: "actor", label: "Who", type: "text", filter: "text" },
        { key: "action", label: "Action", type: "select", options: Object.values(ACTIONS), filter: "select" },
        { key: "entity", label: "Record type", type: "text", filter: "text" },
        { key: "record", label: "Record", type: "text", filter: "text" },
        { key: "fields", label: "Changed fields", type: "text", filter: "text" }
      ],
      titleOf: r => `${str(r.action)} ${str(r.entity)} ${str(r.record)}`,
      blank: () => ({})
    }
  };

  return { customers, teams, people, grants, audit };
}
