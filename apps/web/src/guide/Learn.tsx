/**
 * Learn screen (catalogue M25.1, M25.2): every walk-through and video tutorial, and the list shown in the help drawer.
 */
import { useEffect, useState } from "react";
import { CheckCircle2, Play, Video } from "lucide-react";
import { loadVideos, type VideoInfo } from "./Assistant";
import { doneTours } from "./runTour";
import { TOURS, toursFor, type Tour } from "./tours";

export function useVideos(): VideoInfo[] {
  const [videos, setVideos] = useState<VideoInfo[]>([]);
  useEffect(() => { void loadVideos().then(setVideos); }, []);
  return videos;
}

export function TourList({ tours, live, onShow, onWatch }: { tours: readonly Tour[]; live: boolean; onShow(t: Tour): void; onWatch(v: VideoInfo): void }) {
  const videos = useVideos();
  const done = doneTours();
  return (
    <ul className="tour-list">
      {tours.map(t => {
        const v = videos.find(x => x.id === t.id);
        const runnable = live || t.demo;
        return (
          <li key={t.id} className="card" data-tour-id={t.id}>
            <div>
              <strong>{t.title}</strong> {done.includes(t.id) && <CheckCircle2 size={14} className="done" aria-label="Done" />}
              <div className="small muted">{t.summary} · {t.steps.length} steps{v ? ` · video ${Math.round(v.seconds)} s` : ""}</div>
            </div>
            <span className="grow" />
            <button className="btn primary sm" disabled={!runnable} title={runnable ? "Play the walk-through on this screen" : "Sign in to run this walk-through"} onClick={() => onShow(t)}><Play size={14} /> Show me</button>
            {v && <button className="btn neutral sm" onClick={() => onWatch(v)}><Video size={14} /> Watch</button>}
          </li>
        );
      })}
    </ul>
  );
}

export function Learn({ live, onShow, onWatch }: { live: boolean; onShow(t: Tour): void; onWatch(v: VideoInfo): void }) {
  const videos = useVideos();
  return (
    <section className="page">
      <h1>Learn SyNECC</h1>
      <p className="lead">Guided walk-throughs play on the real screens, step by step; videos show the same tasks on the demo data with captions. While you work, the assistant suggests the one that fits when something seems hard (turn it off in the profile menu).</p>
      <div className="kpis">
        <div className="kpi"><span>{TOURS.length}</span>Walk-throughs</div>
        <div className="kpi"><span>{videos.length}</span>Videos</div>
        <div className="kpi"><span>{doneTours().length}</span>Done by you (this browser)</div>
      </div>
      <TourList tours={TOURS} live={live} onShow={onShow} onWatch={onWatch} />
    </section>
  );
}

export { toursFor };
