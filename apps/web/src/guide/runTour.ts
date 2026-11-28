/**
 * Plays a tour script on the real screen with Driver.js (MIT). Manual mode: the person clicks Next / Back / Esc.
 * Auto mode (the video recorder): every step is shown for a fixed time and the timeline is returned for captions.
 */
import { driver, type Driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";
import type { Tour, TourAction } from "./tours";

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

/** The same actions a person would do; used before a step is shown. */
export async function runAction(a: TourAction | undefined): Promise<void> {
  if (!a) return;
  const click = (el: Element | null) => el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  switch (a) {
    case "openFirstRow": q('[data-tour="grid-row"]')?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); break;
    case "closeRecord": click(q('[data-tour="record"] button[aria-label="Close"]')); break;
    case "openPalette": window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })); break;
    case "closePalette": { const s = q(".scrim.top"); s?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); break; }
    case "openModuleMenu": click(q('[data-tour="module-switcher"]')); break;
    case "closeMenus": document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); break;
    case "selectFirstRow": click(q('[data-tour="grid-row"] input[type="checkbox"]')); break;
    case "clearSelection": click(q('[data-tour="bulk-bar"] .link')); break;
    case "openFirstSite": click(q(".site-table tr.clickable")); break;
  }
  await wait(450);
}

const DONE_KEY = "synecc.tours.done";
export function doneTours(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
}
function markDone(id: string) {
  try { localStorage.setItem(DONE_KEY, JSON.stringify([...new Set([...doneTours(), id])])); } catch { /* storage unavailable */ }
}

export interface TimelineEntry { start: number; end: number; title: string; text: string }
let current: Driver | undefined;

export function playTour(tour: Tour, opts: { auto?: { stepMs: number }; onEnd?(completed: boolean): void } = {}): Promise<TimelineEntry[]> {
  current?.destroy();
  const steps: DriveStep[] = tour.steps.map(s => ({
    element: s.target ? `[data-tour="${s.target}"]` : undefined,
    popover: { title: s.title, description: s.text }
  }));
  return new Promise(resolve => {
    let completed = false;
    const d = driver({
      steps,
      showProgress: true,
      progressText: "{{current}} of {{total}}",
      nextBtnText: "Next",
      prevBtnText: "Back",
      doneBtnText: "Done",
      allowClose: !opts.auto,
      showButtons: opts.auto ? [] : ["next", "previous", "close"],
      popoverClass: "synecc-tour",
      onNextClick: async (_el, _step, { state }) => {
        const i = state.activeIndex ?? 0;
        if (i >= steps.length - 1) { completed = true; markDone(tour.id); d.destroy(); return; }
        await runAction(tour.steps[i + 1]?.before);
        d.moveNext();
      },
      onDestroyed: () => { current = undefined; opts.onEnd?.(completed); if (!opts.auto) resolve([]); }
    });
    current = d;
    if (!opts.auto) {
      void runAction(tour.steps[0]?.before).then(() => d.drive());
      return;
    }
    // Auto mode: show each step for stepMs and return when each caption starts and ends (epoch ms, for the recorder).
    void (async () => {
      const timeline: TimelineEntry[] = [];
      for (let i = 0; i < steps.length; i++) {
        await runAction(tour.steps[i]?.before);
        const start = Date.now();
        if (i === 0) d.drive(0); else d.moveTo(i);
        await wait(opts.auto!.stepMs);
        timeline.push({ start, end: Date.now(), title: tour.steps[i]!.title, text: tour.steps[i]!.text });
      }
      completed = true;
      d.destroy();
      resolve(timeline);
    })();
  });
}
