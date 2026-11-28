/**
 * Assistant (catalogue M25.3): notices when someone struggles on a screen and suggests the matching walk-through or
 * video. Signals stay in the browser (nothing is sent or stored on the server):
 *  - repeated clicks: 3 or more clicks on the same element within 1.5 s
 *  - an empty search: a list or Ctrl+K search that finds nothing
 *  - an abandoned record: closed without saving after changes
 *  - Help opened on the screen
 *  - hesitation: no action for 45 s on a screen visited fewer than 3 times
 * One suggestion at a time, at most one every 3 minutes; "Not now" for the session, "Don't suggest this again" for good.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { GraduationCap, Play, Video, X } from "lucide-react";
import { doneTours } from "./runTour";
import { TOURS, toursFor, type Tour } from "./tours";

export type SignalKind = "rage" | "empty-search" | "abandon" | "help" | "hesitation";
export interface Signal { kind: SignalKind; target?: string }

/** Screens and components report signals with this; the assistant listens. */
export function emitSignal(s: Signal): void {
  window.dispatchEvent(new CustomEvent<Signal>("synecc:signal", { detail: s }));
}

export interface VideoInfo { id: string; title: string; seconds: number }
let videoIndex: Promise<VideoInfo[]> | undefined;
/** Recorded tutorials (scripts/tutorials/record.mjs writes media/tutorials/index.json). */
export function loadVideos(): Promise<VideoInfo[]> {
  videoIndex ??= fetch("/media/tutorials/index.json").then(r => (r.ok ? r.json() as Promise<VideoInfo[]> : []), () => []);
  return videoIndex;
}

const NEVER_KEY = "synecc.assistant.never";
const readNever = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(NEVER_KEY) ?? "[]"); return Array.isArray(v) ? v as string[] : []; } catch { return []; } };
const VISITS_KEY = "synecc.assistant.visits";

const PREFERRED: Record<SignalKind, string[]> = {
  rage: [], "empty-search": ["find-in-list", "search-data"], abandon: ["open-record"], help: [], hesitation: []
};
const REASON: Record<SignalKind, string> = {
  rage: "That looked like it was not doing what you expected.",
  "empty-search": "Nothing matched that search.",
  abandon: "You closed a record without saving.",
  help: "Here is a guided walk-through of this screen.",
  hesitation: "New to this screen?"
};

/** Chooses the tour to suggest for a signal on a screen; undefined when there is nothing useful to offer. */
export function chooseTour(screen: string, s: Signal, opts: { live: boolean; never: readonly string[]; snoozed: ReadonlySet<string>; done: readonly string[] }): Tour | undefined {
  const usable = toursFor(screen).filter(t => (opts.live || t.demo) && !opts.never.includes(t.id) && !opts.snoozed.has(t.id) && (t.screen === "*" || t.screen === screen || t.screens.includes(screen)));
  if (!usable.length) return undefined;
  if (s.kind === "rage" && s.target) { const hit = usable.find(t => t.steps.some(st => st.target === s.target)); if (hit) return hit; }
  for (const id of PREFERRED[s.kind]) { const t = usable.find(x => x.id === id); if (t) return t; }
  const fresh = usable.filter(t => !opts.done.includes(t.id));
  if (s.kind === "hesitation") return fresh[0];
  return fresh[0] ?? usable[0];
}

export function useAssistant({ screen, enabled, live }: { screen: string; enabled: boolean; live: boolean }) {
  const [suggestion, setSuggestion] = useState<{ tour: Tour; reason: string } | undefined>();
  const snoozed = useRef(new Set<string>());
  const lastShown = useRef(0);
  const offer = useCallback((s: Signal) => {
    if (!enabled || Date.now() - lastShown.current < 3 * 60000) return;
    const tour = chooseTour(screen, s, { live, never: readNever(), snoozed: snoozed.current, done: doneTours() });
    if (!tour) return;
    lastShown.current = Date.now();
    setSuggestion({ tour, reason: REASON[s.kind] });
  }, [enabled, screen, live]);

  // Signals from screens, plus repeated clicks and hesitation detected here.
  useEffect(() => {
    if (!enabled) return;
    const onSignal = (e: Event) => offer((e as CustomEvent<Signal>).detail);
    let clicks: { el: Element; t: number }[] = [];
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest("button, a, [role], td, input, label") ?? null;
      if (!el || el.closest(".assistant, .driver-popover")) return;
      const now = Date.now();
      clicks = [...clicks.filter(c => now - c.t < 1500 && c.el === el), { el, t: now }];
      if (clicks.length >= 3) { clicks = []; offer({ kind: "rage", target: el.closest("[data-tour]")?.getAttribute("data-tour") ?? undefined }); }
    };
    let visits: Record<string, number> = {};
    try { visits = JSON.parse(localStorage.getItem(VISITS_KEY) ?? "{}") as Record<string, number>; } catch { /* storage unavailable */ }
    visits[screen] = (visits[screen] ?? 0) + 1;
    try { localStorage.setItem(VISITS_KEY, JSON.stringify(visits)); } catch { /* storage unavailable */ }
    let idle: ReturnType<typeof setTimeout> | undefined;
    const arm = () => { if (idle) clearTimeout(idle); if ((visits[screen] ?? 0) < 3) idle = setTimeout(() => offer({ kind: "hesitation" }), 45000); };
    arm();
    window.addEventListener("synecc:signal", onSignal);
    document.addEventListener("click", onClick, true);
    for (const ev of ["keydown", "pointerdown", "wheel"]) window.addEventListener(ev, arm, { passive: true });
    return () => {
      window.removeEventListener("synecc:signal", onSignal);
      document.removeEventListener("click", onClick, true);
      for (const ev of ["keydown", "pointerdown", "wheel"]) window.removeEventListener(ev, arm);
      if (idle) clearTimeout(idle);
    };
  }, [enabled, screen, offer]);

  useEffect(() => { setSuggestion(undefined); }, [screen]);

  const notNow = () => { if (suggestion) snoozed.current.add(suggestion.tour.id); setSuggestion(undefined); };
  const never = () => {
    if (suggestion) try { localStorage.setItem(NEVER_KEY, JSON.stringify([...new Set([...readNever(), suggestion.tour.id])])); } catch { /* storage unavailable */ }
    setSuggestion(undefined);
  };
  return { suggestion, notNow, never, clear: () => setSuggestion(undefined) };
}

export function AssistantPanel({ suggestion, onShow, onWatch, onNotNow, onNever }: {
  suggestion: { tour: Tour; reason: string }; onShow(): void; onWatch?: () => void; onNotNow(): void; onNever(): void;
}) {
  return (
    <aside className="assistant" role="status" aria-live="polite">
      <header><GraduationCap size={18} aria-hidden="true" /><strong>Need a hand?</strong><span className="grow" /><button className="icon-btn" aria-label="Not now" onClick={onNotNow}><X size={16} /></button></header>
      <p className="small muted">{suggestion.reason}</p>
      <p><b>{suggestion.tour.title}</b><br /><span className="small">{suggestion.tour.summary}</span></p>
      <div className="row-actions">
        <button className="btn primary sm" onClick={onShow}><Play size={14} /> Show me</button>
        {onWatch && <button className="btn neutral sm" onClick={onWatch}><Video size={14} /> Watch the video</button>}
      </div>
      <button className="link small" onClick={onNever}>Don't suggest this again</button>
    </aside>
  );
}

export function VideoModal({ video, onClose }: { video: VideoInfo; onClose(): void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="scrim top" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog video-dialog" role="dialog" aria-modal="true" aria-label={video.title}>
        <header className="row-actions"><h2>{video.title}</h2><span className="grow" /><button className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        <video controls autoPlay src={`/media/tutorials/${video.id}.webm`}>
          <track kind="captions" srcLang="en" label="English" src={`/media/tutorials/${video.id}.vtt`} default />
        </video>
        <p className="muted small">Recorded on the demo data. Captions can be turned off with the CC button.</p>
      </div>
    </div>
  );
}

export const ALL_TOURS = TOURS;
