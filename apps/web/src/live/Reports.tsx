/** Report library (M13.1): pick a report and a format, download it. Reports contain only what you are granted. */
import { useEffect, useState } from "react";
import { Download, FileSpreadsheet, FileText, FileType, Globe } from "lucide-react";
import type { ApiClient } from "./api";

interface ReportDef { id: string; title: string; description: string; perCompany: boolean }
const FORMATS = [
  { id: "xlsx", label: "Excel", icon: FileSpreadsheet },
  { id: "docx", label: "Word", icon: FileType },
  { id: "csv", label: "CSV", icon: FileText },
  { id: "html", label: "HTML", icon: Globe }
] as const;

/** Downloads a file from the API with the bearer token (the browser cannot send it on a plain link). */
export async function downloadFrom(api: ApiClient, path: string, init?: { method?: "POST"; body?: unknown }): Promise<void> {
  const res = await api.raw(path, init);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "synecc-export";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function Reports({ api, customerId, customerName }: { api: ApiClient; customerId: string | undefined; customerName: string }) {
  const [reports, setReports] = useState<ReportDef[]>([]);
  const [busy, setBusy] = useState<string | undefined>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  useEffect(() => { void api.get<{ items: ReportDef[] }>("/reports").then(r => setReports(r.items)); }, [api]);

  const run = async (r: ReportDef, format: string) => {
    const key = `${r.id}:${format}`;
    setBusy(key); setMsg(undefined);
    try {
      await downloadFrom(api, `/reports/${r.id}?format=${format}${r.perCompany && customerId ? `&customerId=${customerId}` : ""}`);
      setMsg({ ok: true, text: `${r.title} downloaded as ${format.toUpperCase()}.` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "The report could not be generated." }); }
    finally { setBusy(undefined); }
  };

  return (
    <section className="page">
      <h1>Reports</h1>
      <p className="lead">Ready-made reports for <b>{customerName}</b> (change the company in the top bar). Excel has a summary sheet and one sheet per table; Word and HTML are for sharing and printing; CSV holds the main table. Each report contains only what you are allowed to see.</p>
      {msg && <p className={`notice ${msg.ok ? "" : "error-note"}`}>{msg.text}</p>}
      <div className="report-grid" data-tour="report-list">
        {reports.map(r => (
          <article key={r.id} className="report-card">
            <h2>{r.title}</h2>
            <p className="muted">{r.description}</p>
            <p className="small muted">{r.perCompany ? `Company: ${customerName}` : "All companies you can see"}</p>
            <div className="report-actions">
              {FORMATS.map(f => (
                <button key={f.id} type="button" className="btn neutral sm" disabled={!!busy || (r.perCompany && !customerId)} onClick={() => void run(r, f.id)}>
                  {busy === `${r.id}:${f.id}` ? <Download size={15} /> : <f.icon size={15} />} {f.label}
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
