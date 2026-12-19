import { useMemo } from "react";
import { buildTextCached, DEFAULT_FONT, FONT_IDS, FONTS, TEXT_CLEAR_DEFAULT, TEXT_CLEAR_MAX, textMinHeight, tubeEngraveMax, TEXT_MIN_HEIGHT, type FontId, type LightenIssue, type Point2, type TextItem } from "@frckickoff/shared";
import { Field } from "./Field";
import { loopsPath } from "./svgPath";

export const MAX_TEXTS = 4;

/** A new text, placed at `at`. Heights start just above the minimum for the mode and font. */
export function newText(at: Point2, mode: TextItem["mode"] = "engraved", tube = false): TextItem {
  const font: FontId = DEFAULT_FONT;
  const min = textMinHeight(font, mode);
  return { text: "5090", mode, height: Math.max(mode === "engraved" ? 0.6 : 1, Math.round((min + 0.05) * 100) / 100), at, angleDeg: 0, depth: 0.02, font, clearMargin: TEXT_CLEAR_DEFAULT, ...(tube ? { orientation: "along" as const } : {}) };
}

/** Raise the height to the minimum of this font and mode (switching mode or font must keep the letters legal). */
function legalHeight(t: TextItem): number {
  const min = textMinHeight(t.font, t.mode);
  return t.height < min ? Math.round((min + 0.05) * 100) / 100 : t.height;
}

/** Switching mode keeps the letters legal: a through-cut text is taller than an engraved one. */
export function withMode(t: TextItem, mode: TextItem["mode"]): TextItem {
  const next = { ...t, mode };
  return { ...next, height: legalHeight(next) };
}

/** Switching font keeps the letters legal too (every font has its own minimum). */
export function withFont(t: TextItem, font: FontId): TextItem {
  const next = { ...t, font };
  return { ...next, height: legalHeight(next) };
}

/** The generator names a text "text 2 (...)" in its messages; this picks the messages that belong to text number n (0-based). */
export function issuesForText(issues: readonly LightenIssue[], n: number): LightenIssue[] {
  return issues.filter((i) => i.message.includes(`text ${n + 1} (`));
}

/** Letters drawn from the same generator the part is cut from (cached), centred on the box. */
function Preview({ item }: { item: TextItem }) {
  const shape = useMemo(() => {
    const b = buildTextCached({ ...item, at: [0, 0] });
    if (b.pieces.length === 0) return null;
    const loops = b.pieces.map((p) => p.loop);
    const all = [...loops, ...b.pieces.flatMap((p) => p.islands)];
    const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const l of loops) {
      box.minX = Math.min(box.minX, l.bbox[0]);
      box.minY = Math.min(box.minY, l.bbox[1]);
      box.maxX = Math.max(box.maxX, l.bbox[2]);
      box.maxY = Math.max(box.maxY, l.bbox[3]);
    }
    return { d: loopsPath({ top: 0 }, all), box };
  }, [item]);
  if (!shape) return <div className="lt-textprev lt-textprev-empty muted cnc-small">No letters to show yet.</div>;
  const { box } = shape;
  const pad = 0.15;
  return (
    <svg className="lt-textprev" viewBox={`${box.minX - pad} ${-box.maxY - pad} ${box.maxX - box.minX + 2 * pad} ${box.maxY - box.minY + 2 * pad}`} role="img" aria-label={`Preview of the letters: ${item.text}`}>
      <path d={shape.d} fillRule="evenodd" fill={item.mode === "through" ? "#bfe7ff" : "#e8b84a"} />
    </svg>
  );
}

export function TextEditor({ texts, onChange, issues, defaultAt, selected, onSelect, where, spotFor, tube = false, wall }: { tube?: boolean; wall?: number; texts: readonly TextItem[]; onChange: (t: TextItem[]) => void; issues: readonly LightenIssue[]; defaultAt: Point2; selected: number | null; onSelect: (i: number | null) => void; where: string; spotFor?: (item: TextItem, existing: readonly TextItem[]) => Point2 | null }) {
  const set = (i: number, patch: Partial<TextItem>) => onChange(texts.map((t, k) => (k === i ? { ...t, ...patch } : t)));
  return (
    <div className="lt-texts">
      {texts.length === 0 && <p className="muted cnc-small">No text yet. Add up to {MAX_TEXTS} short texts (a team number, a part name).</p>}
      {texts.map((t, i) => {
        const mine = issuesForText(issues, i);
        const min = textMinHeight(t.font, t.mode);
        const fontInfo = FONTS[t.font ?? DEFAULT_FONT];
        return (
          <fieldset key={i} className={`lt-text${selected === i ? " is-on" : ""}`} onFocus={() => onSelect(i)} onPointerDown={() => onSelect(i)}>
            <legend>Text {i + 1}</legend>
            <label htmlFor={`lt-text-${where}-${i}`}>Words</label>
            <input id={`lt-text-${where}-${i}`} value={t.text} maxLength={32} onChange={(e) => set(i, { text: e.target.value })} />
            <div className="lt-seg" role="radiogroup" aria-label={`Text ${i + 1} mode`}>
              <button type="button" role="radio" aria-checked={t.mode === "engraved"} aria-pressed={t.mode === "engraved"} onClick={() => onChange(texts.map((x, k) => (k === i ? withMode(x, "engraved") : x)))}>Engraved</button>
              <button type="button" role="radio" aria-checked={t.mode === "through"} aria-pressed={t.mode === "through"} onClick={() => onChange(texts.map((x, k) => (k === i ? withMode(x, "through") : x)))}>Cut through</button>
            </div>
            <label htmlFor={`lt-font-${where}-${i}`}>Font</label>
            <select id={`lt-font-${where}-${i}`} value={t.font ?? DEFAULT_FONT} onChange={(e) => onChange(texts.map((x, k) => (k === i ? withFont(x, e.target.value as FontId) : x)))}>
              <optgroup label="Stencil: best for cut-through">
                {FONT_IDS.filter((id) => FONTS[id].stencil).map((id) => <option key={id} value={id}>{FONTS[id].label} (best for cut-through)</option>)}
              </optgroup>
              <optgroup label="Other fonts">
                {FONT_IDS.filter((id) => !FONTS[id].stencil).map((id) => <option key={id} value={id}>{FONTS[id].label}</option>)}
              </optgroup>
            </select>
            <p className="muted cnc-small">{fontInfo.hint}{fontInfo.stencil ? "" : " Cut-through text gets bridges added automatically so no letter drops out."}</p>
            <Field label="Letter height" unit="in" value={t.height} min={0.25} max={6} step={0.05} onChange={(v) => set(i, { height: v })} hint={`Smallest that cuts well in ${fontInfo.label}: ${textMinHeight(t.font, "engraved")} in engraved, ${textMinHeight(t.font, "through")} in cut through (the 1/8 in bit).`} />
            {t.mode === "engraved" && <Field label="Engraving depth" unit="in" value={t.depth} min={0.01} max={tube && wall !== undefined ? tubeEngraveMax(wall) : 0.05} step={0.005} onChange={(v) => set(i, { depth: v })} hint={tube ? "On a tube: 0.01 to 0.03 in, and 0.03 in of wall must stay under the letters." : undefined} />}
            {tube ? (
              <div className="lt-seg" role="radiogroup" aria-label={`Text ${i + 1} direction`}>
                <button type="button" role="radio" aria-checked={(t.orientation ?? "along") === "along"} aria-pressed={(t.orientation ?? "along") === "along"} onClick={() => set(i, { orientation: "along" })}>Along the tube</button>
                <button type="button" role="radio" aria-checked={t.orientation === "across"} aria-pressed={t.orientation === "across"} onClick={() => set(i, { orientation: "across" })}>Across the tube</button>
              </div>
            ) : (
              <Field label="Angle" unit="deg" value={t.angleDeg} min={-180} max={180} step={1} onChange={(v) => set(i, { angleDeg: v })} />
            )}
            <Field label="Clear zone around the text" unit="in" value={t.clearMargin ?? TEXT_CLEAR_DEFAULT} min={0} max={TEXT_CLEAR_MAX} step={0.05} onChange={(v) => set(i, { clearMargin: v })} hint="No pattern holes or cutouts inside the text's box grown by this much (shown as a dashed box)." />
            <div className="lt-pair">
              <Field label="Position, along" unit="in" value={Math.round(t.at[0] * 100) / 100} min={-100} max={100} step={0.05} onChange={(v) => set(i, { at: [v, t.at[1]] })} />
              <Field label="Position, across" unit="in" value={Math.round(t.at[1] * 100) / 100} min={-100} max={100} step={0.05} onChange={(v) => set(i, { at: [t.at[0], v] })} />
            </div>
            <p className="muted cnc-small">Or drag the yellow square on the drawing. This text needs at least {min} in.</p>
            <Preview item={t} />
            {mine.map((m, k) => (
              <p key={k} className={`lt-text-issue lt-text-issue-${m.severity}`} role={m.severity === "error" ? "alert" : "status"}>{m.message.replace(/^.*?text \d+ \("[^"]*"\)(?::\s*)?/, (all) => (all.endsWith(" ") || all.endsWith(":") ? "" : "This text"))}</p>
            ))}
            <button type="button" onClick={() => { onChange(texts.filter((_, k) => k !== i)); onSelect(null); }}>Remove text {i + 1}</button>
          </fieldset>
        );
      })}
      <div className="lt-seg" role="group" aria-label="Add text">
        {(["engraved", "through"] as const).map((m) => (
          <button key={m} type="button" disabled={texts.length >= MAX_TEXTS} onClick={() => { const fresh = newText(defaultAt, m, tube); onChange([...texts, { ...fresh, at: spotFor?.(fresh, texts) ?? defaultAt }]); onSelect(texts.length); }}>
            {m === "engraved" ? "Add engraved text" : "Add cut-through text"}
          </button>
        ))}
      </div>
      {texts.length >= MAX_TEXTS && <p className="muted cnc-small">{MAX_TEXTS} texts is the most.</p>}
    </div>
  );
}

export { TEXT_MIN_HEIGHT };
