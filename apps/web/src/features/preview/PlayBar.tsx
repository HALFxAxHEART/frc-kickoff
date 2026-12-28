import type { Playback } from "./labHooks";

export function PlayBar({ play, count, time }: { play: Playback; count: number; time: number }) {
  const last = Math.max(0, count - 1);
  return (
    <div className="il-playback">
      <button className="primary" onClick={play.toggle}>
        {play.playing ? "Pause" : play.index >= last ? "Replay" : "Play"}
      </button>
      <input type="range" aria-label="Time" min={0} max={last} value={play.index} onChange={(e) => play.seek(Number(e.target.value))} />
      <span className="muted il-time">{time.toFixed(2)} s</span>
      <select value={play.slowMo} onChange={(e) => play.setSlowMo(Number(e.target.value))} aria-label="Playback speed">
        <option value={0.1}>0.1× (super slow)</option>
        <option value={0.25}>0.25×</option>
        <option value={0.5}>0.5×</option>
        <option value={1}>1× real time</option>
      </select>
    </div>
  );
}

export function Tile({ k, v, tone }: { k: string; v: string; tone?: "good" | "bad" }) {
  return (
    <div className={"il-tile" + (tone ? ` ${tone}` : "")}>
      <div className="v">{v}</div>
      <div className="k">{k}</div>
    </div>
  );
}
