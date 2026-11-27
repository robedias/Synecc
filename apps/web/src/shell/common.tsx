/** Shared shell pieces: icons, stored preferences, toasts and the confirmation dialog. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell, BookOpen, Building2, Calculator, CalendarClock, Gauge, Globe, KeyRound, Network, Plug, Router, Ruler,
  ScrollText, Server, Settings, Shield, User, Users, type LucideIcon
} from "lucide-react";

export const ICONS: Record<string, LucideIcon> = {
  network: Network, gauge: Gauge, globe: Globe, router: Router, server: Server, calendar: CalendarClock,
  ruler: Ruler, calculator: Calculator, shield: Shield, scroll: ScrollText, bell: Bell, users: Users,
  building: Building2, book: BookOpen, key: KeyRound, settings: Settings, plug: Plug, user: User
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const C = ICONS[name] ?? Network;
  return <C size={size} aria-hidden="true" strokeWidth={1.8} />;
}

/** Per-browser preference (favorites, sidebar state, grid density). Moves to the user profile API (M02.5) in P1. */
export function useStored<T>(key: string, initial: T, valid: (v: unknown) => v is T): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try { const raw = localStorage.getItem(key); if (raw !== null) { const v: unknown = JSON.parse(raw); if (valid(v)) return v; } } catch { /* storage unavailable */ }
    return initial;
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } }, [key, value]);
  return [value, setValue];
}

export const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string");
export const isBool = (v: unknown): v is boolean => typeof v === "boolean";
export const isString = (v: unknown): v is string => typeof v === "string";

/* ---------- Toasts ---------- */
interface Toast { id: number; text: string; tone: "good" | "warn" | "crit" | "info" }
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const push = useCallback((text: string, tone: Toast["tone"] = "good") => {
    const id = next.current++;
    setToasts(t => [...t, { id, text, tone }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map(t => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Confirmation dialog ---------- */
export interface ConfirmOptions {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  /** Text of a checkbox the user must tick before confirming (acknowledging the impact). */
  acknowledge?: string;
}

export function ConfirmDialog({ options, onClose }: { options: ConfirmOptions; onClose: (ok: boolean) => void }) {
  const [ack, setAck] = useState(!options.acknowledge);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input, button.neutral")?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="scrim top" onMouseDown={e => { if (e.target === e.currentTarget) onClose(false); }}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-body" ref={ref}>
        <h2 id="dlg-title">{options.title}</h2>
        <p id="dlg-body">{options.body}</p>
        {options.acknowledge && (
          <label className="ack"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /> {options.acknowledge}</label>
        )}
        <div className="dialog-actions">
          <button className="btn neutral" onClick={() => onClose(false)}>Cancel</button>
          <button className={`btn ${options.danger ? "danger" : "primary"}`} disabled={!ack} onClick={() => onClose(true)}>{options.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(() => Promise.resolve(false));
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  const ask = useCallback((options: ConfirmOptions) => new Promise<boolean>(resolve => setPending({ options, resolve })), []);
  const close = useCallback((ok: boolean) => { setPending(p => { p?.resolve(ok); return null; }); }, []);
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {pending && <ConfirmDialog options={pending.options} onClose={close} />}
    </ConfirmCtx.Provider>
  );
}

export const UNSAVED: ConfirmOptions = {
  title: "Unsaved changes",
  body: "There are unsaved changes. Do you really want to leave?",
  confirmLabel: "Leave without saving",
  danger: true
};

/* ---------- Excel export (server-side, M13.1) ---------- */
export type ExcelExporter = (title: string, columns: { key: string; label: string; type?: "text" | "number" | "percent" | "date" }[], rows: Record<string, string | number | null>[]) => Promise<void>;
const ExportCtx = createContext<ExcelExporter | undefined>(undefined);
export const ExportProvider = ExportCtx.Provider;
export const useExcelExport = () => useContext(ExportCtx);
/* ---------- Close the open record (breadcrumb "back to list") ---------- */
const RecordCloseCtx = createContext(0);
export const RecordCloseProvider = RecordCloseCtx.Provider;
/** A number that changes every time the shell asks the open record drawer to close. */
export const useRecordClose = () => useContext(RecordCloseCtx);
/* ---------- Animated background (sign-in and, optionally, the interface) ---------- */
export const BACKGROUND_URL: string = (import.meta.env.VITE_BACKGROUND_URL as string | undefined) || "/media/background.gif";

function useReducedMotion(): boolean {
  const q = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : undefined;
  const [reduced, setReduced] = useState(!!q?.matches);
  useEffect(() => {
    if (!q) return;
    const on = () => setReduced(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, [q]);
  return reduced;
}

/** Decorative animated layer behind the content; hidden when the file is missing or the person prefers reduced motion. */
export function AnimatedBackground({ variant, strength = "subtle" }: { variant: "signin" | "app"; strength?: "subtle" | "medium" }) {
  const [failed, setFailed] = useState(false);
  const reduced = useReducedMotion();
  if (failed || reduced) return null;
  return (
    <div className={`anim-bg on-${variant} ${strength}`} aria-hidden="true">
      <img src={BACKGROUND_URL} alt="" onError={() => setFailed(true)} draggable={false} />
    </div>
  );
}