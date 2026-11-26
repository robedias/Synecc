/**
 * My profile (catalogue M02.2) and access review (M03.4).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_PALETTE_ID, PALETTES } from "@synecc/ui";
import { CONTEXTS } from "../modules";
import { useToast } from "../shell/common";
import type { ApiClient } from "./api";
import type { Me } from "./governance";

const ZONES = ["Etc/GMT", "Europe/London", "Europe/Lisbon", "Europe/Berlin", "America/Sao_Paulo", "America/New_York", "America/Chicago", "America/Los_Angeles", "Asia/Singapore", "Asia/Kolkata", "Australia/Sydney"];

export function Profile({ api, me, customers, palette, setPalette, onSaved }: {
  api: ApiClient; me: Me; customers: { id: string; name: string }[]; palette: string; setPalette(p: string): void; onSaved(p: { defaultCustomerId: string | null; startScreen: string | null }): void;
}) {
  const p = me.person as Me["person"] & { defaultCustomerId?: string | null; startScreen?: string | null };
  const [timeZone, setTimeZone] = useState(p.timeZone);
  const [company, setCompany] = useState(p.defaultCustomerId ?? "");
  const [screen, setScreen] = useState(p.startScreen ?? "");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const screens = useMemo(() => CONTEXTS.flatMap(c => c.groups.flatMap(g => g.items.map(i => ({ id: i.id, label: `${c.label} > ${g.label} > ${i.label}` })))), []);
  const save = async () => {
    setBusy(true);
    try {
      await api.patch("/me/preferences", { timeZone, palette, defaultCustomerId: company || null, startScreen: screen || null });
      onSaved({ defaultCustomerId: company || null, startScreen: screen || null });
      toast("Profile saved.");
    } catch (e) { toast(e instanceof Error ? e.message : "Could not save", "crit"); } finally { setBusy(false); }
  };
  return (
    <section className="page">
      <h1>My profile</h1>
      <p className="lead">How SyNECC opens for you. Your name, email and password come from your company or Systal account (Keycloak) and are changed there.</p>
      <div className="card profile-form">
        <div className="who"><strong>{p.displayName}</strong><span className="muted">{p.email}</span></div>
        <label>Time zone<select value={timeZone} onChange={e => setTimeZone(e.target.value)}>{[...new Set([timeZone, ...ZONES])].map(z => <option key={z}>{z}</option>)}</select></label>
        <label>Palette<select value={palette} onChange={e => setPalette(e.target.value)}>{PALETTES.map(x => <option key={x.id} value={x.id}>{x.name}{x.id === DEFAULT_PALETTE_ID ? " (default)" : ""}</option>)}</select></label>
        <label>Company selected when I sign in<select value={company} onChange={e => setCompany(e.target.value)}><option value="">The first one in the list</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Screen shown when I sign in<select value={screen} onChange={e => setScreen(e.target.value)}><option value="">The last screen I used</option>{screens.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <div className="perm">
          <div className="pop-title">My access</div>
          <ul>{me.grants.map(g => <li key={g.id}>{g.customerName}: {g.modules.join(", ")} ({g.role}{g.validTo ? `, until ${g.validTo.slice(0, 10)}` : ""})</li>)}
            {!me.grants.length && <li>No active grant. Ask a platform administrator for access.</li>}</ul>
        </div>
        <div><button className="btn primary" disabled={busy} onClick={() => void save()}>Save <kbd>Ctrl+S</kbd></button></div>
      </div>
    </section>
  );
}

interface ReviewGrant { id: string; customerId: string; customerName: string; subjectKind: string; subjectName: string; email: string | null; role: string; modules: string[];
  validFrom: string; validTo: string | null; expired: boolean; future: boolean; endingSoon: boolean; neverSignedIn: boolean; disabled: boolean; lastSignIn: string | null; inactive: boolean; emptyTeam: boolean }
interface Review { customerId: string; reviewedAt: string; reviewedBy: string | null; notes: string | null; grants: number; revoked: number }

const flags = (g: ReviewGrant) => [g.expired && "expired", g.future && "not started", g.endingSoon && "ends within 30 days", g.neverSignedIn && "never signed in",
  g.disabled && (g.subjectKind === "team" ? "team inactive" : "person disabled"), g.inactive && "no sign-in for 90 days", g.emptyTeam && "team has no members"].filter(Boolean) as string[];

export function AccessReview({ api, onOpen }: { api: ApiClient; onOpen(screen: string): void }) {
  const [data, setData] = useState<{ grants: ReviewGrant[]; reviews: Review[]; intervalDays: number } | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [pick, setPick] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [onlyFlagged, setOnlyFlagged] = useState(true);
  const toast = useToast();
  const load = useCallback(async () => {
    try { setData(await api.get("/access-review")); setError(undefined); } catch (e) { setError(e instanceof Error ? e.message : "Could not load"); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <section className="page"><h1>Access review</h1><p className="notice error-note">{error}</p></section>;
  if (!data) return <section className="page"><h1>Access review</h1><p className="muted">Loading…</p></section>;
  const companies = [...new Map(data.grants.map(g => [g.customerId, g.customerName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const review = (id: string) => data.reviews.find(r => r.customerId === id);
  const due = (id: string) => { const r = review(id); return !r || Date.now() - Date.parse(r.reviewedAt) > data.intervalDays * 86400000; };
  const current = pick || companies[0]?.[0] || "";
  const list = data.grants.filter(g => g.customerId === current && (!onlyFlagged || flags(g).length));
  const signOff = async () => {
    try { await api.post("/access-reviews", { customerId: current, notes: notes || undefined }); setNotes(""); toast("Review recorded."); await load(); }
    catch (e) { toast(e instanceof Error ? e.message : "Could not record the review", "crit"); }
  };
  return (
    <section className="page">
      <h1>Access review</h1>
      <p className="lead">Every {data.intervalDays} days, review who can see each company: expired and ending grants, people who never signed in or have not signed in for 90 days, disabled people, inactive or empty teams. Revoke what is no longer needed in Access grants (or in the team or person), then record the review.</p>
      <div className="kpis">
        <div className="kpi"><span>{data.grants.length}</span>Grants</div>
        <div className="kpi sev-warning"><span>{data.grants.filter(g => flags(g).length).length}</span>Grants to look at</div>
        <div className="kpi sev-critical"><span>{companies.filter(([id]) => due(id)).length}</span>Companies due for review</div>
      </div>
      <div className="review-layout">
        <aside className="card">
          {companies.map(([id, name]) => {
            const r = review(id);
            return <button key={id} className={`tree-all ${id === current ? "on" : ""}`} onClick={() => setPick(id)}>
              <span>{name}<br /><span className="muted small">{r ? `Reviewed ${r.reviewedAt.slice(0, 10)}` : "Never reviewed"}</span></span>
              {due(id) && <span className="tree-count crit">due</span>}</button>;
          })}
        </aside>
        <div>
          <label className="small"><input type="checkbox" checked={onlyFlagged} onChange={e => setOnlyFlagged(e.target.checked)} /> Only grants that need attention</label>
          <div className="ep-scroll">
            <table className="dgrid ep">
              <thead><tr><th>Team or person</th><th>Modules</th><th>Role</th><th>Valid</th><th>Last sign-in</th><th>Attention</th></tr></thead>
              <tbody>
                {list.map(g => <tr key={g.id}><td>{g.subjectKind === "team" ? "Team: " : ""}{g.subjectName}{g.email ? <span className="muted small"> {g.email}</span> : null}</td><td>{g.modules.join(", ")}</td><td>{g.role}</td>
                  <td className="small">{g.validFrom.slice(0, 10)} → {g.validTo?.slice(0, 10) ?? "no end"}</td><td className="small">{g.lastSignIn?.slice(0, 10) ?? (g.subjectKind === "team" ? "" : "none recorded")}</td>
                  <td>{flags(g).map(f => <span key={f} className="pill warn">{f}</span>)}</td></tr>)}
                {!list.length && <tr><td colSpan={6} className="empty">Nothing needs attention for this company.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="access-form">
            <label className="wide">Review notes<textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} maxLength={2000} placeholder="What you checked and changed" /></label>
            <div className="actions">
              <button className="btn neutral sm" onClick={() => onOpen("grants")}>Open Access grants</button>
              <button className="btn primary sm" disabled={!current} onClick={() => void signOff()}>Record review for {companies.find(([id]) => id === current)?.[1]}</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
