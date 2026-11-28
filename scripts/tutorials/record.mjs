/**
 * SyNECC video tutorials (catalogue M25.2): plays every demo-capable tour script in the running Dev web app with
 * Playwright, records a 1280x720 WebM per tour and writes WebVTT captions from the steps actually shown.
 * Uses the Microsoft Edge (or Chrome) already installed on the machine; nothing is downloaded: frames come from the
 * DevTools screencast and are encoded to WebM by the browser itself (canvas + MediaRecorder), so no ffmpeg is needed.
 *
 *   pnpm run dev:web                      (in another terminal)
 *   pnpm run tutorials:record [-- --base http://localhost:5173 --step 3500 --only navigation,export]
 *
 * Output: apps/web/public/media/tutorials/<tour>.webm + .vtt + index.json (git-ignored, rebuilt any time).
 * Demo mode only: synthetic data, nothing signed in, so no customer data can appear in a video.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const base = arg("base", "http://localhost:5173");
const stepMs = Number(arg("step", "3500"));
const only = (arg("only", "") ?? "").split(/[\s,]+/).filter(Boolean);
const out = resolve("apps/web/public/media/tutorials");
const tmp = resolve(".tutorials-tmp");
mkdirSync(out, { recursive: true });
rmSync(tmp, { recursive: true, force: true });

const vttTime = ms => { const t = Math.max(0, ms); const h = Math.floor(t / 3600000), m = Math.floor(t / 60000) % 60, s = Math.floor(t / 1000) % 60, f = Math.floor(t % 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(f).padStart(3, "0")}`; };

const browser = await chromium.launch({ channel: process.env.SYNECC_BROWSER ?? "msedge", headless: true }).catch(() => chromium.launch({ channel: "chrome", headless: true }));
const index = [];
try {
  // The list of tours comes from the app itself, so the recorder never drifts from the scripts.
  const probe = await browser.newPage();
  await probe.goto(base);
  const tours = await probe.evaluate(async () => (await import("/src/guide/tours.ts")).TOURS.filter(t => t.demo).map(t => ({ id: t.id, title: t.title })));
  await probe.close();
  for (const tour of tours.filter(t => !only.length || only.includes(t.id))) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: "no-preference" });
    const page = await context.newPage();
    await page.goto(base);
    const demo = page.getByRole("button", { name: /explore with demo data/i });
    if (await demo.count()) await demo.click();
    await page.waitForFunction(() => !!window.__synecc, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    // Capture frames while the tour plays (each frame keeps the wall-clock time it was shown).
    const frames = [];
    const cdp = await context.newCDPSession(page);
    cdp.on("Page.screencastFrame", f => { frames.push({ data: f.data, at: Date.now() }); cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined); });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: 1280, maxHeight: 720 });
    await page.waitForTimeout(500);
    const timeline = await page.evaluate(([id, ms]) => window.__synecc.playTour(id, ms), [tour.id, stepMs]);
    await page.waitForTimeout(800);
    await cdp.send("Page.stopScreencast");
    await context.close();
    if (!frames.length) throw new Error(`No frames captured for ${tour.id}`);
    const videoStart = frames[0].at;
    // Encode: replay the frames on a canvas at their original times and record it with MediaRecorder.
    const enc = await browser.newPage();
    await enc.setContent("<canvas id='c' width='1280' height='720'></canvas>");
    const b64 = await enc.evaluate(async (fr) => {
      const c = document.getElementById("c"), g = c.getContext("2d");
      const imgs = await Promise.all(fr.map(f => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = `data:image/jpeg;base64,${f.data}`; })));
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm;codecs=vp9", videoBitsPerSecond: 2500000 });
      const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      g.drawImage(imgs[0], 0, 0, 1280, 720);
      rec.start(250);
      const start = performance.now();
      for (let k = 0; k < fr.length; k++) {
        const due = fr[k].at - fr[0].at, now = performance.now() - start;
        if (due > now) await new Promise(r => setTimeout(r, due - now));
        g.drawImage(imgs[k], 0, 0, 1280, 720);
      }
      await new Promise(r => setTimeout(r, 700));
      await new Promise(r => { rec.onstop = r; rec.stop(); });
      const buf = new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer());
      let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, frames);
    await enc.close();
    writeFileSync(join(out, `${tour.id}.webm`), Buffer.from(b64, "base64"));
    const cues = timeline.map((c, i) => `${i + 1}\n${vttTime(c.start - videoStart)} --> ${vttTime(c.end - videoStart)}\n${c.title}\n${c.text}\n`);
    writeFileSync(join(out, `${tour.id}.vtt`), `WEBVTT\n\n${cues.join("\n")}`);
    const seconds = Math.round(((timeline.at(-1)?.end ?? Date.now()) - videoStart) / 100) / 10;
    index.push({ id: tour.id, title: tour.title, seconds });
    console.info(`Recorded ${tour.id} (${timeline.length} steps, ${frames.length} frames, ${seconds} s)`);
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
writeFileSync(join(out, "index.json"), JSON.stringify(index, null, 2));
console.info(`${index.length} tutorials written to ${out}`);
