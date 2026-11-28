/**
 * Access section of the team and person drawers (M03.3): which customers and modules this team or person can see,
 * and, for platform administrators, buttons to grant, change or revoke access right there.
 */
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useConfirm, useToast } from "../shell/common";
import type { ApiClient } from "./api";
import { MODULE_LABELS, MODULES, ROLES, type ApiGrant } from "./governance";

interface Draft { id?: string; customerId: string; role: string; modules: string[]; validFrom: string; validTo: string }

export function SubjectAccess({ api, kind, subjectId, subjectName, grants, customers, isAdmin, reload }: {
  api: ApiClient; kind: "team" | "person"; subjectId: string; subjectName: string; grants: ApiGrant[];
  customers: { id: string; name: string }[]; isAdmin: boolean; reload(): Promise<void>;
}) {
  const mine = grants.filter(g => (kind === "team" ? g.subjectTeamId : g.subjectPersonId) === subjectId);
  const [draft, setDraft] = useState<Draft | undefined>();
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  const save = async () => {
    if (!draft) return;
    if (!draft.customerId || !draft.modules.length) { toast("Choose a customer and at least one module.", "warn"); return; }
    setBusy(true);
    try {
      const body = { customerId: draft.customerId, role: draft.role, modules: draft.modules, validFrom: draft.validFrom || undefined, validTo: draft.validTo || null,
        ...(kind === "team" ? { subjectTeamId: subjectId } : { subjectPersonId: subjectId }) };
      if (draft.id) await api.put(`/grants/${draft.id}`, body); else await api.post("/grants", body);
      await reload();
      toast(`Access ${draft.id ? "changed" : "granted"} for ${subjectName}.`);
      setDraft(undefined);
    } catch (e) { toast(e instanceof Error ? e.message : "The grant could not be saved.", "crit"); } finally { setBusy(false); }
  };

  const revoke = async (g: ApiGrant) => {
    const ok = await confirm({ title: `Revoke access to ${g.customerName ?? "this customer"}?`, body: `${subjectName} loses ${g.modules.map(m => MODULE_LABELS[m] ?? m).join(", ")} on ${g.customerName ?? "the customer"} at the next request${kind === "team" ? ", for every member of the team" : ""}.`,
      acknowledge: "I understand who loses access.", confirmLabel: "Revoke", danger: true });
    if (!ok) return;
    try { await api.del(`/grants/${g.id}`); await reload(); toast("Access revoked.", "warn"); } catch (e) { toast(e instanceof Error ? e.message : "Could not revoke", "crit"); }
  };

  return (
    <section className="endpoints" data-tour="access-section">
      <header>
        <h3>Access <span className="muted">({mine.length} grant{mine.length === 1 ? "" : "s"})</span></h3>
        {isAdmin && !draft && <button type="button" className="btn secondary sm" onClick={() => setDraft({ customerId: customers[0]?.id ?? "", role: "viewer", modules: ["dns", "dhcp", "ipam"], validFrom: "", validTo: "" })}><Plus size={15} /> Grant access</button>}
      </header>
      <div className="ep-scroll">
        <table className="dgrid ep">
          <thead><tr><th>Customer</th><th>Modules</th><th>Role</th><th>Valid</th><th>State</th>{isAdmin && <th className="actions">Actions</th>}</tr></thead>
          <tbody>
            {mine.map(g => (
              <tr key={g.id}>
                <td>{g.customerName}</td>
                <td>{g.modules.map(m => <span key={m} className="pill info">{MODULE_LABELS[m] ?? m}</span>)}</td>
                <td>{ROLES[g.role] ?? g.role}</td>
                <td className="small">{g.validFrom.slice(0, 10)} → {g.validTo ? g.validTo.slice(0, 10) : "no end"}</td>
                <td><span className={`pill ${g.active ? "good" : "warn"}`}>{g.active ? "Active" : "Inactive"}</span></td>
                {isAdmin && <td className="actions">
                  <button type="button" className="icon-btn" title="Change" aria-label={`Change access to ${g.customerName ?? ""}`}
                    onClick={() => setDraft({ id: g.id, customerId: g.customerId, role: g.role, modules: g.modules, validFrom: g.validFrom.slice(0, 10), validTo: g.validTo?.slice(0, 10) ?? "" })}><Pencil size={15} /></button>
                  <button type="button" className="icon-btn danger" title="Revoke" aria-label={`Revoke access to ${g.customerName ?? ""}`} onClick={() => void revoke(g)}><Trash2 size={15} /></button>
                </td>}
              </tr>
            ))}
            {!mine.length && <tr><td colSpan={isAdmin ? 6 : 5} className="empty">No direct grants.{kind === "person" ? " The person may still reach customers through a team." : ""}</td></tr>}
          </tbody>
        </table>
      </div>
      {draft && (
        <div className="access-form">
          <label>Customer
            <select value={draft.customerId} onChange={e => setDraft({ ...draft, customerId: e.target.value })}>
              {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Role
            <select value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value })}>
              {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label>Valid from <input type="date" value={draft.validFrom} onChange={e => setDraft({ ...draft, validFrom: e.target.value })} /></label>
          <label>Valid to <input type="date" value={draft.validTo} onChange={e => setDraft({ ...draft, validTo: e.target.value })} /></label>
          <div className="wide">
            <span className="small muted">Modules</span>
            <div className="checks" role="group" aria-label="Modules">
              {MODULES.map(m => (
                <label key={m} className={`check ${draft.modules.includes(m) ? "on" : ""}`}>
                  <input type="checkbox" checked={draft.modules.includes(m)} onChange={e => setDraft({ ...draft, modules: e.target.checked ? [...draft.modules, m] : draft.modules.filter(x => x !== m) })} />
                  {MODULE_LABELS[m]}
                </label>
              ))}
            </div>
          </div>
          <div className="actions">
            <button type="button" className="btn primary sm" disabled={busy} onClick={() => void save()}>{draft.id ? "Save change" : "Grant"}</button>
            <button type="button" className="btn neutral sm" disabled={busy} onClick={() => setDraft(undefined)}>Cancel</button>
            <span className="muted small">Empty dates: from now, with no end. Changes apply at the next request.</span>
          </div>
        </div>
      )}
    </section>
  );
}
