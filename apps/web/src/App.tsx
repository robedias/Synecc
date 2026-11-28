/**
 * SyNECC app shell (M01.1): persistent layout with an app switcher, top bar and collapsible sidebar;
 * only the content area changes. Data screens use the standard CRUD engine (M01.4).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_PALETTE_ID, PALETTES } from "@synecc/ui";
import { CONTEXTS } from "./modules";
import { locate, pushRecent, screenCommands, toggleFavorite, type Command } from "./engine/nav";
import type { EntityDef, Row } from "./engine/types";
import { CUSTOMERS, customers, grants, people, subnets, teams, zones } from "./demo/data";
import { customerEntity, grantEntity, personEntity, subnetEntity, teamEntity, zoneEntity } from "./demo/entities";
import { CrudPage } from "./crud/CrudPage";
import { SubnetPlanner } from "./SubnetPlanner";
import { WorldClocks } from "./WorldClocks";
import { Sidebar } from "./shell/Sidebar";
import { TopBar, type Role } from "./shell/TopBar";
import { CommandPalette } from "./shell/CommandPalette";
import { HelpCentre, HelpDrawer } from "./shell/Help";
import { AnimatedBackground, ConfirmProvider, ExportProvider, OpenRequestProvider, RecordCloseProvider, type OpenRequest, ToastProvider, UNSAVED, type ExcelExporter, isBool, isString, isStringArray, useConfirm, useStored, useToast } from "./shell/common";
import { ApiClient } from "./live/api";
import { authConfigured, restoreSession, signIn, signOut, userManager } from "./live/auth";
import { useGovernance, type Me } from "./live/governance";
import { liveSubnetEntity, liveZoneEntity, SubnetEndpoints, useInventory } from "./live/inventory";
import { Capacity } from "./live/Capacity";
import { Connectors } from "./live/Connectors";
import { AlertInbox, AlertRules } from "./live/Alerts";
import { downloadFrom, Reports } from "./live/Reports";
import { SubjectAccess } from "./live/Access";
import { Imports, Servers } from "./live/Imports";
import { DataSources } from "./live/DataSources";
import { AccessReview, Profile } from "./live/Profile";
import { Licences, SystemHealth } from "./live/SystemHealth";
import { Ipv6, Vlans } from "./live/Vlans";
import { Forecast, Insights } from "./live/Insights";
import { AssistantPanel, emitSignal, useAssistant, VideoModal, type VideoInfo } from "./guide/Assistant";
import { Learn, TourList, toursFor, useVideos } from "./guide/Learn";
import { playTour } from "./guide/runTour";
import { tourById, type Tour } from "./guide/tours";
import { DhcpOptions, Leases, LocationAttributes, LocationSection, Sites } from "./live/Sites";
import { Addresses, CmdbItems, Devices, ExecutiveDashboard, Issues, Ranges, Records } from "./live/screens";
import type { User } from "oidc-client-ts";

const ENTITIES: Record<string, { entity: EntityDef; seed: Row[]; description: string }> = {
  customers: { entity: customerEntity, seed: customers, description: "Every object in SyNECC belongs to one customer. Customers are SyNECC's own records, so they can be edited here." },
  teams: { entity: teamEntity, seed: teams, description: "Systal teams. Grant a team access to a customer and module once, and every member inherits it." },
  people: { entity: personEntity, seed: people, description: "Systal and customer staff who can sign in. Customer staff only ever see their own customer." },
  grants: { entity: grantEntity, seed: grants, description: "Who can see which customer and which modules, with what role and for how long." },
  subnets: { entity: subnetEntity, seed: subnets, description: "Subnets imported from every DDI platform of the selected customer, correlated in one list." },
  zones: { entity: zoneEntity, seed: zones, description: "DNS zones imported from the selected customer's platforms." }
};

const isRole = (v: unknown): v is Role => v === "platform-admin" || v === "analyst";

function Placeholder({ id }: { id: string }) {
  const at = locate(CONTEXTS, id);
  return (
    <section className="page placeholder">
      <h1>{at?.item.label}</h1>
      <p className="lead">This screen is planned in the build catalogue{at?.item.catalog ? ` as ${at.item.catalog}` : ""}. It will use the same shell and the same grid and drawer as the screens that are already live, so it will look and behave the same way.</p>
      <p className="muted">Live now: Customers, Teams, People, Access grants, Subnets, DNS zones, Subnet planner, Time zones and clocks.</p>
    </section>
  );
}

function Settings() {
  return (
    <section className="page">
      <h1>Time zones and clocks</h1>
      <p className="lead">Your default time zone is GMT unless you change it in your profile. Click your clock to add clocks for other zones; remove one with its × button.</p>
      <div className="card"><WorldClocks /></div>
    </section>
  );
}

interface Live { api: ApiClient; me: Me; signOut(): void }

/** Screens served from the API when signed in. Platform data (subnets, zones) stays demo data until the importers land. */
const LIVE_SCREENS = new Set(["customers", "teams", "people", "grants", "audit"]);

function Shell({ live }: { live?: Live }) {
  const [palette, setPalette] = useStored("synecc.palette", DEFAULT_PALETTE_ID, (v): v is string => typeof v === "string" && PALETTES.some(p => p.id === v));
  const [active, setActive] = useStored("synecc.screen", "customers", (v): v is string => isString(v) && !!locate(CONTEXTS, v));
  const [collapsed, setCollapsed] = useStored("synecc.sidebar.collapsed", false, isBool);
  const [openGroups, setOpenGroups] = useStored<string[]>("synecc.sidebar.groups", ["directory", "ipam"], isStringArray);
  const [favorites, setFavorites] = useStored<string[]>("synecc.favorites", ["subnets", "planner"], isStringArray);
  const [recents, setRecents] = useStored<string[]>("synecc.recents", [], isStringArray);
  const [demoRole, setRole] = useStored<Role>("synecc.demo.role", "platform-admin", isRole);
  const [background, setBackground] = useStored<string>("synecc.background", "off", (v): v is string => v === "off" || v === "subtle" || v === "medium");
  const [assistantMode, setAssistantMode] = useStored<string>("synecc.assistant", "on", (v): v is string => v === "on" || v === "off");
  const [video, setVideo] = useState<VideoInfo | undefined>();
  const role: Role = live ? (live.me.person.isPlatformAdmin ? "platform-admin" : "analyst") : demoRole;
  const gov = useGovernance(live?.api, role === "platform-admin");
  const customerNames = live ? gov.data.customers.map(c => c.name) : [...CUSTOMERS];
  const [customerPick, setCustomer] = useState<string>(CUSTOMERS[0]);
  const customer = customerNames.includes(customerPick) ? customerPick : customerNames[0] ?? "";
  const [contextId, setContextId] = useState(() => locate(CONTEXTS, active)?.context.id ?? "governance");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [alertTick, setAlertTick] = useState(0);
  const [bell, setBell] = useState<{ title: string; severity: string; when: string }[] | undefined>();
  const [record, setRecord] = useState<string | undefined>();
  const [dirty, setDirty] = useState(false);
  const [closeSignal, setCloseSignal] = useState(0);
  const [openRequest, setOpenRequest] = useState<OpenRequest | undefined>();
  const [request, setRequest] = useState<{ screen: string; r: { kind: "open"; id: string; nonce: number } | { kind: "new"; nonce: number } } | undefined>();
  const [data, setData] = useState<Record<string, Row[]>>(() => Object.fromEntries(Object.entries(ENTITIES).map(([k, v]) => [k, v.seed])));
  const confirm = useConfirm();
  const toast = useToast();

  useEffect(() => {
    if (palette === DEFAULT_PALETTE_ID) document.documentElement.removeAttribute("data-palette");
    else document.documentElement.setAttribute("data-palette", palette);
  }, [palette]);

  // Warn before closing the browser tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const context = CONTEXTS.find(c => c.id === contextId) ?? CONTEXTS[0]!;

  const navigate = useCallback(async (id: string) => {
    if (dirty && !(await confirm(UNSAVED))) return false;
    const at = locate(CONTEXTS, id);
    if (!at) return false;
    setActive(id);
    setOpenRequest(r => (r && r.entity === id ? r : undefined));
    setContextId(at.context.id);
    setRecents(r => pushRecent(r, id));
    setRecord(undefined);
    setDirty(false);
    setRequest(undefined);
    return true;
  }, [dirty, confirm, setActive, setRecents]);

  const switchContext = (id: string) => {
    const ctx = CONTEXTS.find(c => c.id === id);
    if (!ctx) return;
    const inCtx = locate(CONTEXTS, active)?.context.id === id;
    if (inCtx) { setContextId(id); return; }
    const first = ctx.groups[0]?.items[0]?.id;
    if (first) void navigate(first);
  };

  const onToggleFavorite = (id: string) => {
    const res = toggleFavorite(favorites, id);
    if (res.full) toast("You can pin up to 5 favorites. Unpin one first.", "warn");
    setFavorites(res.favorites);
  };

  // Guided learning (M25): walk-throughs on the real screen, videos, and the assistant.
  const videos = useVideos();
  const startTour = useCallback(async (t: Tour, auto?: { stepMs: number }) => {
    setHelpOpen(false);
    if (t.screen !== "*" && t.screen !== active && !(await navigate(t.screen))) return [];
    await new Promise(r => setTimeout(r, 900));
    return playTour(t, { auto });
  }, [active, navigate]);
  const assistant = useAssistant({ screen: active, enabled: assistantMode === "on", live: !!live });
  useEffect(() => { if (helpOpen) emitSignal({ kind: "help" }); }, [helpOpen]);
  // The video recorder (scripts/tutorials/record.mjs) drives tours through this hook in Dev builds only.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as { __synecc?: unknown };
    w.__synecc = { playTour: (id: string, stepMs = 3500) => { const t = tourById(id); return t ? startTour(t, { stepMs }) : Promise.resolve([]); } };
    return () => { delete w.__synecc; };
  }, [startTour]);

  const previous = recents.find(r => r !== active && locate(CONTEXTS, r));
  const back = previous ? { label: locate(CONTEXTS, previous)!.item.label, go: () => void navigate(previous) } : undefined;
  const closeRecord = async () => {
    if (dirty && !(await confirm(UNSAVED))) return;
    setDirty(false);
    setCloseSignal(n => n + 1);
  };

  // Alt+Left: previous screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.altKey && e.key === "ArrowLeft" && previous) { e.preventDefault(); void navigate(previous); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, navigate]);

  // Ctrl+K anywhere opens the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(o => !o); }
      if (e.key === "F1") { e.preventDefault(); setHelpOpen(o => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const commands = useMemo<Command[]>(() => {
    const screens = screenCommands(CONTEXTS);
    const actions: Command[] = [
      ...(role === "platform-admin" ? [
        { id: "new:customers", label: "Add customer", hint: "Governance > Directory", kind: "action" as const, keywords: ["new", "create"] },
        { id: "new:teams", label: "Add team", hint: "Governance > Directory", kind: "action" as const, keywords: ["new", "create"] },
        { id: "new:people", label: "Add person", hint: "Governance > Directory", kind: "action" as const, keywords: ["new", "create", "user"] },
        { id: "new:grants", label: "Grant access", hint: "Governance > Access", kind: "action" as const, keywords: ["new", "permission"] }
      ] : []),
      { id: "theme", label: "Toggle light / dark theme", hint: "Appearance", kind: "action", keywords: ["palette", "theme"] },
      { id: "sidebar", label: collapsed ? "Expand menu" : "Collapse menu", hint: "Layout", kind: "action", keywords: ["sidebar"] }
    ];
    const sources: [string, EntityDef, Row[]][] = Object.entries(ENTITIES).map(([screen, { entity }]) => {
      const ls = live && LIVE_SCREENS.has(screen) ? gov.screens?.[screen as keyof NonNullable<typeof gov.screens>] : undefined;
      return [screen, ls?.entity ?? entity, ls?.rows ?? data[screen] ?? []];
    });
    const records: Command[] = sources.flatMap(([screen, entity, list]) =>
      list.filter(r => !entity.customerScoped || r.customer === customer).map(r => ({
        id: `rec:${screen}:${r.id}`, label: entity.titleOf(r), hint: `${entity.plural[0]?.toUpperCase()}${entity.plural.slice(1)}`, kind: "record" as const
      })));
    return [...screens, ...actions, ...records];
  }, [role, collapsed, data, customer, live, gov.screens]);

  const run = async (c: Command) => {
    setPaletteOpen(false);
    // A data hit from the global search: switch to its company, open its screen, then its record.
    if (c.id.startsWith("hit:")) {
      const [, screen, cid, ...rest] = c.id.split(":");
      const id = rest.join(":");
      const cust = gov.data.customers.find(x => x.id === cid);
      if (cust) setCustomer(cust.name);
      if (!screen) return;
      setOpenRequest({ entity: screen, id, label: c.label, nonce: Date.now() });
      await navigate(screen);
      return;
    }
    if (c.kind === "screen") { await navigate(c.id); return; }
    if (c.id === "theme") { setPalette(PALETTES.find(p => p.id === palette)?.mode === "dark" ? "systal-light" : DEFAULT_PALETTE_ID); return; }
    if (c.id === "sidebar") { setCollapsed(!collapsed); return; }
    const [kind, screen, id] = c.id.split(":");
    if (!screen || !(await navigate(screen))) return;
    if (kind === "new") setRequest({ screen, r: { kind: "new", nonce: Date.now() } });
    if (kind === "rec" && id) setRequest({ screen, r: { kind: "open", id, nonce: Date.now() } });
  };

  const customerId = live ? gov.data.customers.find(c => c.name === customer)?.id : undefined;
  const searchData = useMemo(() => live ? async (q: string): Promise<Command[]> => {
    const r = await live.api.get<{ items: { type: string; customerId: string; customer: string; id: string; label: string; detail: string | null; screen: string }[] }>(`/search?q=${encodeURIComponent(q)}`);
    return r.items.map(h => ({ id: `hit:${h.screen}:${h.customerId}:${h.id}`, label: h.label, hint: [h.type, h.customer, h.detail].filter(Boolean).join(" · "), kind: "record" as const }));
  } : undefined, [live]);
  // My profile (M02.2): the company and screen chosen for sign-in, applied once when the customers have loaded.
  const [startApplied, setStartApplied] = useState(false);
  useEffect(() => {
    if (!live || startApplied || !gov.data.customers.length) return;
    const pr = live.me.person as typeof live.me.person & { defaultCustomerId?: string | null; startScreen?: string | null };
    const c = gov.data.customers.find(x => x.id === pr.defaultCustomerId);
    if (c) setCustomer(c.name);
    if (pr.startScreen && locate(CONTEXTS, pr.startScreen)) void navigate(pr.startScreen);
    setStartApplied(true);
  }, [live, startApplied, gov.data.customers, navigate]);
  const inv = useInventory(live?.api, customerId, active);
  // Notification bell (M14.2): open alerts of the selected company, refreshed every minute and after changes.
  useEffect(() => {
    if (!live || !customerId) { setBell(undefined); return; }
    let cancelled = false;
    const load = () => live.api.get<{ items: { title: string; severity: string; status: string; lastSeen: string }[] }>(`/customers/${customerId}/alerts?status=active`)
      .then(r => { if (!cancelled) setBell(r.items.filter(a => a.status === "open").map(a => ({ title: a.title, severity: a.severity, when: a.lastSeen.replace("T", " ").slice(0, 16) + " UTC" }))); },
        () => { if (!cancelled) setBell(undefined); });
    void load();
    const t = setInterval(() => void load(), 60000);
    return () => { cancelled = true; clearInterval(t); };
  }, [live, customerId, alertTick]);
  const inventoryScreen = live && (active === "subnets" || active === "zones") ? {
    entity: active === "subnets" ? liveSubnetEntity : liveZoneEntity,
    rows: inv.rows,
    description: active === "subnets"
      ? "Subnets imported from the selected customer's DDI platforms. Open one to see every endpoint in it, correlated across IPAM, DHCP and DNS."
      : "DNS zones imported from the selected customer's platforms.",
    ops: undefined
  } : undefined;
  const liveScreen = inventoryScreen ?? (live && LIVE_SCREENS.has(active) ? gov.screens?.[active as keyof NonNullable<typeof gov.screens>] : undefined);
  const def = liveScreen ? { entity: liveScreen.entity, seed: liveScreen.rows, description: liveScreen.description } : ENTITIES[active];

  // Save the palette to the profile when signed in (M02.5); per-browser storage stays as the fast path.
  useEffect(() => {
    if (live && palette !== live.me.person.palette) void live.api.patch("/me/preferences", { palette }).catch(() => undefined);
  }, [live, palette]);
  const label = locate(CONTEXTS, active)?.item.label ?? "";
  const setRows = useCallback((update: (rows: Row[]) => Row[]) => setData(d => ({ ...d, [active]: update(d[active] ?? []) })), [active]);
  const all = liveScreen ? liveScreen.rows : data[active] ?? [];
  const rows = def?.entity.customerScoped ? all.filter(r => r.customer === customer) : all;

  const excel = useMemo<ExcelExporter | undefined>(() => live
    ? (title, columns, rows) => downloadFrom(live.api, "/export", { method: "POST", body: { title: title.slice(0, 120), format: "xlsx", columns, rows } })
    : undefined, [live]);

  return (
    <ExportProvider value={excel}>
    <RecordCloseProvider value={closeSignal}>
    <OpenRequestProvider value={openRequest}>
    {background !== "off" && <AnimatedBackground variant="app" strength={background === "medium" ? "medium" : "subtle"} />}
    <div className={`shell ${collapsed ? "is-collapsed" : ""} ${background !== "off" ? "has-anim-bg" : ""}`}>
      <TopBar contexts={CONTEXTS} context={context} onSwitchContext={switchContext} active={active} record={record}
        onNavigate={id => void navigate(id)} onCloseRecord={() => void closeRecord()} back={back}
        onOpenPalette={() => setPaletteOpen(true)} customers={customerNames} customer={customer} setCustomer={c => void (async () => { if (!dirty || await confirm(UNSAVED)) { setCustomer(c); setDirty(false); } })()}
        palette={palette} setPalette={setPalette} role={role} setRole={setRole} background={background} setBackground={setBackground}
        assistant={assistantMode} setAssistant={setAssistantMode}
        user={live ? { name: live.me.person.displayName, email: live.me.person.email, grants: live.me.grants.length } : undefined} onSignOut={live?.signOut} onHelp={() => setHelpOpen(true)}
        alerts={bell} onOpenAlerts={() => void navigate("alerts")} />
      <Sidebar contexts={CONTEXTS} context={context} active={active} collapsed={collapsed} setCollapsed={setCollapsed}
        openGroups={openGroups} setOpenGroups={setOpenGroups} favorites={favorites} recents={recents}
        onToggleFavorite={onToggleFavorite} onNavigate={id => void navigate(id)} />
      <main className="main" id="main">
        {inventoryScreen && inv.error && <p className="notice error-note">{inv.error}</p>}
        {live && gov.error && <p className="notice error-note">Could not reach the SyNECC API: {gov.error}. Is <code>pnpm run dev:api</code> running?</p>}
        {def ? (
          <CrudPage key={`${active}-${def.entity.customerScoped || inventoryScreen ? customer : ""}`} entity={def.entity} rows={rows}
            setRows={def.entity.customerScoped ? () => undefined : setRows} roleCanEdit={role === "platform-admin"}
            title={label} description={def.description} onRecordTitle={setRecord} onDirtyChange={setDirty}
            request={request?.screen === active ? request.r : undefined} ops={liveScreen?.ops} loading={!!liveScreen && (inventoryScreen ? inv.loading : gov.loading)}
            extra={live && customerId && active === "subnets" ? row => <><LocationSection row={row} /><SubnetEndpoints api={live.api} customerId={customerId} subnetId={row.id} /></>
              : live && (active === "teams" || active === "people") ? row => <SubjectAccess api={live.api} kind={active === "teams" ? "team" : "person"} subjectId={row.id} subjectName={String(row.name ?? "")}
                  grants={gov.data.grants} customers={gov.data.customers.map(c => ({ id: c.id, name: c.name }))} isAdmin={role === "platform-admin"} reload={gov.reload} />
              : undefined} />
        ) : live && active === "dashboard" ? <ExecutiveDashboard api={live.api} customerId={customerId} customerName={customer} onOpen={id => void navigate(id)} />
        : live && active === "issues" ? <Issues key={customer} api={live.api} customerId={customerId} title="Issues and conflicts" description="Every problem SyNECC's checks found in this customer's imported DDI data: IPAM overlaps and conflicts, DHCP range problems and DNS consistency." onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "overlaps" ? <Issues key={customer} api={live.api} customerId={customerId} scope="M05" title="Overlaps and conflicts" description="IPAM problems: subnets defined in several platforms, nested networks, IP conflicts, full and unused subnets, records outside every subnet." onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "reports" ? <Reports api={live.api} customerId={customerId} customerName={customer} />
        : live && active === "alerts" ? <AlertInbox key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} onChanged={() => setAlertTick(t => t + 1)} />
        : live && active === "alert-rules" ? <AlertRules api={live.api} isAdmin={role === "platform-admin"} customers={gov.data.customers.map(c => ({ id: c.id, name: c.name }))} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "connectors" ? <Connectors api={live.api} isAdmin={role === "platform-admin"} customers={gov.data.customers.map(c => ({ id: c.id, name: c.name }))} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "addresses" ? <Addresses key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "devices" ? <Devices key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "insights" ? <Insights api={live.api} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "forecast" ? <Forecast key={customer} api={live.api} customerId={customerId} customerName={customer} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "vlans" ? <Vlans key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "ipv6" ? <Ipv6 key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "system-health" ? <SystemHealth api={live.api} isAdmin={role === "platform-admin"} />
        : live && active === "licences" ? <Licences key={customer} api={live.api} customerId={customerId} customerName={customer} />
        : live && active === "profile" ? <Profile api={live.api} me={live.me} customers={gov.data.customers.map(c => ({ id: c.id, name: c.name }))} palette={palette} setPalette={setPalette}
            onSaved={s => Object.assign(live.me.person, s)} />
        : live && active === "access-review" ? (role === "platform-admin" ? <AccessReview api={live.api} onOpen={id => void navigate(id)} /> : <section className="page"><h1>Access review</h1><p className="lead">Access reviews are done by platform administrators.</p></section>)
        : live && active === "cmdb" ? <CmdbItems key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "data-sources" ? <DataSources key={customer} api={live.api} customerId={customerId} customerName={customer} isAdmin={role === "platform-admin"} onOpen={id => void navigate(id)} />
        : live && active === "imports" ? <Imports key={customer} api={live.api} customerId={customerId} isAdmin={role === "platform-admin"} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "dhcp-servers" ? <Servers key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "sites" ? <Sites key={customer} api={live.api} customerId={customerId} customerName={customer} />
        : live && active === "reservations" ? <Addresses key={`r-${customer}`} reserved api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "leases" ? <Leases key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "dhcp-options" ? <DhcpOptions key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "location-attributes" ? <LocationAttributes api={live.api} isAdmin={role === "platform-admin"} customers={gov.data.customers.map(c => ({ id: c.id, name: c.name }))} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "scopes" ? <Ranges key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : live && active === "records" ? <Records key={customer} api={live.api} customerId={customerId} onRecordTitle={setRecord} onDirtyChange={setDirty} />
        : active === "help" ? <HelpCentre />
        : active === "learn" ? <Learn live={!!live} onShow={t => void startTour(t)} onWatch={setVideo} />
        : active === "capacity" ? (live ? <Capacity api={live.api} onRecordTitle={setRecord} onDirtyChange={setDirty} /> : <section className="page"><h1>Capacity and data volume</h1><p className="lead">Sign in to see the managed data per company. Demo mode has no database.</p></section>)
        : active === "planner" ? <SubnetPlanner /> : active === "settings" ? <Settings /> : <Placeholder id={active} />}
      </main>
      {helpOpen && <HelpDrawer contexts={CONTEXTS} screenId={active} onClose={() => setHelpOpen(false)} onOpenCentre={() => { setHelpOpen(false); void navigate("help"); }}
        tours={<TourList tours={toursFor(active).slice(0, 4)} live={!!live} onShow={t => void startTour(t)} onWatch={v => { setHelpOpen(false); setVideo(v); }} />} />}
      {assistant.suggestion && !helpOpen && !paletteOpen && (
        <AssistantPanel suggestion={assistant.suggestion} onShow={() => { const t = assistant.suggestion!.tour; assistant.clear(); void startTour(t); }}
          onWatch={videos.some(v => v.id === assistant.suggestion!.tour.id) ? () => { setVideo(videos.find(v => v.id === assistant.suggestion!.tour.id)); assistant.clear(); } : undefined}
          onNotNow={assistant.notNow} onNever={assistant.never} />
      )}
      {video && <VideoModal video={video} onClose={() => setVideo(undefined)} />}
      {paletteOpen && <CommandPalette commands={commands} onRun={c => void run(c)} onClose={() => setPaletteOpen(false)} remote={searchData} />}
    </div>
    </OpenRequestProvider>
    </RecordCloseProvider>
    </ExportProvider>
  );
}

/** Sign-in gate: Keycloak when configured; the demo (synthetic data, no API) stays available in Dev builds. */
function AuthGate() {
  const [state, setState] = useState<{ phase: "loading" | "signed-out" | "demo" | "error"; message?: string } | { phase: "live"; live: Live }>({ phase: authConfigured ? "loading" : "demo" });

  useEffect(() => {
    if (!authConfigured) return;
    let cancelled = false;
    const start = async (user: User | null) => {
      if (!user) { if (!cancelled) setState({ phase: "signed-out" }); return; }
      const api = new ApiClient(async () => (await userManager().getUser())?.access_token);
      const me = await api.get<Me>("/me");
      if (!cancelled) setState({ phase: "live", live: { api, me, signOut: () => void api.post("/me/sign-out", {}).catch(() => undefined).finally(() => void signOut()) } });
    };
    restoreSession().then(start).catch((e: unknown) => {
      if (!cancelled) setState({ phase: "error", message: e instanceof Error ? e.message : "Sign-in failed" });
    });
    return () => { cancelled = true; };
  }, []);

  if (state.phase === "live") return <Shell live={state.live} />;
  if (state.phase === "demo") return <Shell />;
  return (
    <div className="signin">
      <AnimatedBackground variant="signin" />
      <div className="signin-card">
        <div className="brand">Sy<b>NECC</b></div>
        <p className="muted">Systal Network Command Center</p>
        {state.phase === "loading" ? <p>Signing you in…</p> : (
          <>
            {state.phase === "error" && <p className="ferr">{state.message}. Check that Keycloak and the API are running, then try again.</p>}
            <button className="btn primary" onClick={() => void signIn()}>Sign in</button>
            <p className="small muted">You sign in with your Systal or company account through Keycloak, with multi-factor authentication.</p>
            {import.meta.env.DEV && <button className="link" onClick={() => setState({ phase: "demo" })}>Explore with demo data instead</button>}
          </>
        )}
      </div>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AuthGate />
      </ConfirmProvider>
    </ToastProvider>
  );
}
