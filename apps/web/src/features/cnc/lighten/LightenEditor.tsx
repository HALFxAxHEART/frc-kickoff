import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { autoLayout, buildPlatePockets, defaultPlateParams, LIGHTEN_MIN, type LightenIssue, type LightenSource, type PlateLayout, type PlateLightenParams, type PlatePattern, type Point2, type TextItem } from "@frckickoff/shared";
import { useTRPC } from "../../../lib/trpc";
import { friendlyError } from "../errors";
import { rememberJob } from "../myJobs";
import { Field } from "./Field";
import { IssueList, StatsPanel } from "./IssueList";
import { PlateCanvas, type Mode, type Selection } from "./PlateCanvas";
import { NESTED_MIN_SIDE, PATTERNS, PatternIcon, layoutChanging, patternInfo } from "./patterns";
import { TextEditor } from "./TextEditor";
import { findTextSpot } from "./textSpot";
import { commit, commitDrag, newHistory, redo, replace, undo, type History } from "./history";
import { NUDGE_BIG, NUDGE_SMALL, addKeepOut, deleteKeepOut, deleteNode, deleteRib, deleteShape, moveShape, nudgeNode, type KeepOut } from "./layoutEdit";
import { useFrameValue } from "./useFrameValue";

export interface Doc {
  params: PlateLightenParams;
  layout: PlateLayout;
}

export function freshDoc(source: LightenSource, pattern?: PlatePattern): Doc {
  const params = defaultPlateParams(source, pattern);
  return { params, layout: autoLayout(source, params) };
}

function editingField(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

export function LightenEditor({ source, initial }: { source: LightenSource; initial: Doc }) {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [hist, setHist] = useState<History<Doc>>(() => newHistory(initial));
  const [mode, setMode] = useState<Mode>("select");
  const [selection, setSelection] = useState<Selection>(null);
  const [highlight, setHighlight] = useState<LightenIssue | null>(null);
  const [focus, setFocus] = useState<{ at: [number, number]; stamp: number } | null>(null);
  const [name, setName] = useState(`${source.name} (lightened)`);
  const dragStart = useRef<Doc | null>(null);
  const merge = useRef<{ key: string; t: number }>({ key: "", t: 0 });
  const doc = hist.present;

  // chevrons take about a second on a big plate, so while the pattern is chevrons the pockets wait for a pause
  const slow = patternInfo(doc.params.pattern).slow === true;
  const [settled, setSettled] = useState(doc);
  useEffect(() => {
    if (!slow) return;
    const t = setTimeout(() => setSettled(doc), 350);
    return () => clearTimeout(t);
  }, [doc, slow]);
  const genDoc = slow ? settled : doc;
  const stale = slow && settled !== doc;
  const { value: result, error: genError } = useFrameValue(genDoc, (d) => buildPlatePockets(source, d.params, d.layout));
  const info = patternInfo(doc.params.pattern);

  /* ---- edits ---- */
  const edit = useCallback((next: Doc, key?: string) => {
    const now = performance.now();
    setHist((h) => {
      if (key && merge.current.key === key && now - merge.current.t < 700 && h.past.length > 0) {
        merge.current.t = now;
        return replace(h, next);
      }
      merge.current = { key: key ?? "", t: now };
      return commit(h, next);
    });
  }, []);

  const onLive = (layout: PlateLayout) =>
    setHist((h) => {
      dragStart.current ??= h.present;
      return replace(h, { ...h.present, layout });
    });
  const onDragEnd = () =>
    setHist((h) => {
      const start = dragStart.current;
      dragStart.current = null;
      merge.current = { key: "", t: 0 };
      return start ? commitDrag(h, start, h.present) : h;
    });

  const setParams = (patch: Partial<PlateLightenParams>, key: string) => {
    const params = { ...doc.params, ...patch };
    const layout = layoutChanging(doc.params, params) ? autoLayout(source, params) : doc.layout;
    edit({ params, layout }, key);
  };

  const [selText, setSelText] = useState<number | null>(null);
  const texts = doc.params.texts ?? [];
  const setTexts = (t: TextItem[]) => edit({ ...doc, params: { ...doc.params, texts: t } }, "texts");
  const onTextMove = (index: number, at: Point2) =>
    setHist((h) => {
      dragStart.current ??= h.present;
      return replace(h, { ...h.present, params: { ...h.present.params, texts: (h.present.params.texts ?? []).map((t, k) => (k === index ? { ...t, at } : t)) } });
    });
  const textIssues = (result?.issues ?? []).filter((i) => i.code.startsWith("text_") || i.code === "floor_thin");

  function pickPattern(p: PlatePattern) {
    if (p === doc.params.pattern) return;
    const params = { ...defaultPlateParams(source, p), keepOuts: doc.params.keepOuts, ...(doc.params.texts ? { texts: doc.params.texts } : {}) };
    setSelection(null);
    edit({ params, layout: autoLayout(source, params) });
  }

  const deleteSelected = useCallback(() => {
    if (!selection) return;
    const d = hist.present;
    if (selection.kind === "rib" && d.layout.kind === "ribs") edit({ ...d, layout: { kind: "ribs", graph: deleteRib(d.layout.graph, selection.index) } });
    else if (selection.kind === "node" && d.layout.kind === "ribs") edit({ ...d, layout: { kind: "ribs", graph: deleteNode(d.layout.graph, selection.id) } });
    else if (selection.kind === "shape" && d.layout.kind === "shapes") edit({ ...d, layout: { kind: "shapes", shapes: deleteShape(d.layout.shapes, selection.id) } });
    else if (selection.kind === "keep") edit({ ...d, params: { ...d.params, keepOuts: deleteKeepOut(d.params.keepOuts, selection.index) } });
    setSelection(null);
  }, [selection, hist.present, edit]);

  const nudge = useCallback(
    (dx: number, dy: number) => {
      const d = hist.present;
      if (selection?.kind === "node" && d.layout.kind === "ribs") edit({ ...d, layout: { kind: "ribs", graph: nudgeNode(d.layout.graph, selection.id, dx, dy) } }, `nudge:${selection.id}`);
      else if (selection?.kind === "shape" && d.layout.kind === "shapes") edit({ ...d, layout: { kind: "shapes", shapes: moveShape(d.layout.shapes, selection.id, dx, dy) } }, `nudge:${selection.id}`);
    },
    [selection, hist.present, edit],
  );

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (editingField(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        setHist((h) => (e.shiftKey ? redo(h) : undo(h)));
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        setHist((h) => redo(h));
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selection) {
          e.preventDefault();
          deleteSelected();
        }
      } else if (e.key === "Escape") {
        setMode("select");
        setSelection(null);
      } else if (e.key.startsWith("Arrow") && selection) {
        const s = e.shiftKey ? NUDGE_BIG : NUDGE_SMALL;
        const dx = e.key === "ArrowLeft" ? -s : e.key === "ArrowRight" ? s : 0;
        const dy = e.key === "ArrowDown" ? -s : e.key === "ArrowUp" ? s : 0;
        if (dx || dy) {
          e.preventDefault();
          nudge(dx, dy);
        }
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selection, deleteSelected, nudge]);

  /* ---- pocket option: thin plates can't take a blind pocket ---- */
  const pocketOk = source.thickness - 0.0625 >= 0.1;
  const maxDepth = Math.max(0.05, Math.round((source.thickness - 0.0625) * 1000) / 1000);

  /* ---- submit ---- */
  const submit = useMutation(
    trpc.cnc.lighten.submit.mutationOptions({
      onSuccess: ({ id }) => {
        rememberJob(id);
        navigate(`/cnc/job/${id}`);
      },
    }),
  );
  const errors = (result?.issues ?? []).filter((i) => i.severity === "error");
  const blocked = !result || errors.length > 0 || genError !== null;
  const why = genError ? "The generator hit a problem. Undo your last change or reset the layout." : !result ? "Working out the pockets…" : errors.length > 0 ? `Fix the ${errors.length} red ${errors.length === 1 ? "problem" : "problems"} first (listed on the right).` : null;

  function pick(i: LightenIssue) {
    setHighlight(i);
    if (i.at) setFocus({ at: i.at, stamp: Date.now() });
  }

  const keepOuts = doc.params.keepOuts;
  const p = doc.params;
  const useCell = info.size.cell !== undefined;
  const useCell2 = info.size.cell2 !== undefined;
  const isRibs = doc.layout.kind === "ribs";
  const sizeRange = useMemo(() => ({ min: p.pattern === "circles" ? 0.3 : 0.25, max: 12 }), [p.pattern]);

  return (
    <div className="lt-page">
      <div className="lt-main">
        <div className="lt-toolbar" role="toolbar" aria-label="Editing tools">
          <div className="lt-seg" role="group" aria-label="Tool">
            <button type="button" aria-pressed={mode === "select"} onClick={() => setMode("select")}>Move</button>
            {isRibs && <button type="button" aria-pressed={mode === "addRib"} onClick={() => setMode("addRib")}>Add rib</button>}
            <button type="button" aria-pressed={mode === "keepOut"} onClick={() => setMode("keepOut")}>Keep this area solid</button>
          </div>
          <div className="lt-seg" role="group" aria-label="History">
            <button type="button" onClick={() => setHist(undo)} disabled={hist.past.length === 0} title="Undo (Ctrl+Z)">Undo</button>
            <button type="button" onClick={() => setHist(redo)} disabled={hist.future.length === 0} title="Redo (Ctrl+Shift+Z)">Redo</button>
            <button type="button" onClick={() => { setSelection(null); edit({ ...doc, layout: autoLayout(source, doc.params) }); }}>Reset layout</button>
          </div>
          <button type="button" className="lt-delete" onClick={deleteSelected} disabled={!selection} title="Delete (Delete key)">
            {selection?.kind === "keep" ? "Delete keep-out" : selection?.kind === "rib" ? "Delete rib" : selection?.kind === "node" ? "Delete node" : "Delete"}
          </button>
        </div>
        <PlateCanvas
          source={source}
          params={doc.params}
          layout={doc.layout}
          result={result}
          mode={mode}
          selection={selection}
          highlight={highlight}
          focus={focus}
          onLive={onLive}
          onDragEnd={onDragEnd}
          onEdit={(layout) => edit({ ...doc, layout })}
          onKeepOut={(k: KeepOut) => edit({ ...doc, params: { ...doc.params, keepOuts: addKeepOut(doc.params.keepOuts, k) } })}
          onSelect={setSelection}
          onTextMove={onTextMove}
          onTextEnd={onDragEnd}
          selectedText={selText}
          onTextSelect={setSelText}
        />
        {stale && <p className="muted cnc-small" role="status">Chevrons are slow to draw. Updating…</p>}
        <ul className="lt-legend cnc-small">
          <li><span className="lt-sw lt-sw-pocket" />Cut away</li>
          <li><span className="lt-sw lt-sw-allowed" />Allowed region</li>
          <li><span className="lt-sw lt-sw-rib" />Rib line (drag the dots)</li>
          <li><span className="lt-sw lt-sw-keep" />Stays solid</li>
        </ul>
        <p className="muted cnc-small">
          {isRibs ? "Drag a dot to move it. Click a rib to select it, double-click a rib to split it. " : "Drag a shape to move it. "}
          Arrow keys nudge the selected dot by 0.01 in (Shift: 0.1 in). Scroll or pinch to zoom, drag the background to pan.
        </p>
      </div>

      <aside className="lt-side">
        <section className="card lt-live" aria-label="Live numbers">
          <h3 className="cnc-h2">Live numbers</h3>
          <StatsPanel stats={result?.stats ?? null} />
        </section>

        <section className="card" aria-label="Problems">
          <h3 className="cnc-h2">Problems and notes</h3>
          {genError && <p className="cnc-error" role="alert">{genError}</p>}
          <IssueList issues={result?.issues ?? []} onPick={pick} selected={highlight} />
          <p className="muted cnc-small">There is no stress check. Look at the parts that take load again before you cut.</p>
        </section>

        <section className="card" aria-label="Pattern">
          <h3 className="cnc-h2">Pattern</h3>
          <div className="lt-patterns" role="radiogroup" aria-label="Pattern">
            {PATTERNS.map((pt) => (
              <button key={pt.id} type="button" role="radio" aria-checked={p.pattern === pt.id} className={`lt-pattern${p.pattern === pt.id ? " is-on" : ""}`} onClick={() => pickPattern(pt.id)}>
                <PatternIcon id={pt.id} />
                <span className="lt-pattern-name">{pt.label}{pt.standard ? <em className="lt-std">standard</em> : null}</span>
                <span className="lt-pattern-line">{pt.line}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card" aria-label="Sizes">
          <h3 className="cnc-h2">Sizes</h3>
          {isRibs && <Field label="Rib width" unit="in" value={p.ribWidth} min={LIGHTEN_MIN.rib} max={1} step={0.01} onChange={(v) => setParams({ ribWidth: v }, "rib")} hint={`Never below ${LIGHTEN_MIN.rib} in (CAD standards).`} />}
          <Field label="Corner fillet" unit="in" value={p.fillet} min={LIGHTEN_MIN.fillet} max={1} step={0.005} onChange={(v) => setParams({ fillet: v }, "fillet")} hint="Never below 0.10 in: the 1/8 in bit can't cut a smaller inside corner." />
          <Field label="Border" unit="in" value={p.border} min={LIGHTEN_MIN.border} max={2} step={0.01} onChange={(v) => setParams({ border: v }, "border")} />
          <Field label="Bolt boss" unit="in" value={p.boltBoss} min={LIGHTEN_MIN.boltBoss} max={2} step={0.01} onChange={(v) => setParams({ boltBoss: v }, "boss")} hint="Solid ring around small bolt holes." />
          <Field label="Bearing ring" unit="in" value={p.bearingRing} min={LIGHTEN_MIN.bearingRing} max={2} step={0.01} onChange={(v) => setParams({ bearingRing: v }, "ring")} hint="Solid ring around bearing bores and big holes." />
          {p.pattern === "nested_triangles" && p.cellSize < NESTED_MIN_SIDE && (
            <p className="lt-warn cnc-small" role="alert">Under about {NESTED_MIN_SIDE} in the inner pieces get narrower than the 1/8 in bit and drop out. Use {NESTED_MIN_SIDE} in or more.</p>
          )}
          {useCell && <Field label={info.size.cell ?? "Size"} unit="in" value={p.cellSize} min={sizeRange.min} max={sizeRange.max} step={0.05} onChange={(v) => setParams({ cellSize: v }, "cell")} />}
          {useCell2 && (
            <Field label={info.size.cell2 ?? "Second size"} unit={p.pattern === "radial" ? undefined : "in"} value={p.cellSize2} min={info.size.cell2Min ?? 0} max={info.size.cell2Max ?? 24} step={info.size.cell2Step ?? 0.05} onChange={(v) => setParams({ cellSize2: v }, "cell2")} />
          )}
          {info.size.angle && <Field label="Angle" unit="deg" value={p.angleDeg} min={-180} max={180} step={1} onChange={(v) => setParams({ angleDeg: v }, "angle")} />}
          {info.size.offset && (
            <>
              <Field label="Slide pattern left / right" unit="in" value={p.offset[0]} min={-6} max={6} step={0.05} onChange={(v) => setParams({ offset: [v, p.offset[1]] }, "ox")} />
              <Field label="Slide pattern up / down" unit="in" value={p.offset[1]} min={-6} max={6} step={0.05} onChange={(v) => setParams({ offset: [p.offset[0], v] }, "oy")} />
            </>
          )}
          {(useCell || useCell2 || info.size.angle) && <p className="muted cnc-small">Changing the pattern size or angle lays the pattern out again. Undo brings your edits back.</p>}

          <fieldset className="lt-depth">
            <legend>Cut</legend>
            <label className="cnc-check"><input type="radio" name="depth" checked={p.depth.kind === "through"} onChange={() => setParams({ depth: { kind: "through" } }, "depth")} /> Cut all the way through</label>
            {pocketOk ? (
              <label className="cnc-check"><input type="radio" name="depth" checked={p.depth.kind === "pocket"} onChange={() => setParams({ depth: { kind: "pocket", depth: maxDepth } }, "depth")} /> Pocket (leave a thin floor)</label>
            ) : (
              <p className="muted cnc-small">Pockets with a floor need a thicker plate (about 1/4 in or more).</p>
            )}
            {p.depth.kind === "pocket" && (
              <Field label="Pocket depth" unit="in" value={p.depth.depth} min={0.02} max={maxDepth} step={0.005} onChange={(v) => setParams({ depth: { kind: "pocket", depth: v } }, "pdepth")} hint={`Plate is ${source.thickness} in thick; the floor left is ${Math.max(0, Math.round((source.thickness - p.depth.depth) * 1000) / 1000)} in.`} />
            )}
          </fieldset>

          {keepOuts.length > 0 && (
            <div className="lt-keeps">
              <h4>Kept solid ({keepOuts.length})</h4>
              <ul>
                {keepOuts.map((k, i) => (
                  <li key={i}>
                    <button type="button" className={selection?.kind === "keep" && selection.index === i ? "is-on" : ""} onClick={() => setSelection({ kind: "keep", index: i })}>
                      {k.kind === "rect" ? `Box ${Math.round((k.max[0] - k.min[0]) * 100) / 100} × ${Math.round((k.max[1] - k.min[1]) * 100) / 100} in` : `Circle ${Math.round(k.radius * 200) / 100} in`}
                    </button>
                    <button type="button" aria-label={`Remove keep-out ${i + 1}`} onClick={() => { edit({ ...doc, params: { ...p, keepOuts: deleteKeepOut(keepOuts, i) } }); setSelection(null); }}>✕</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card" aria-label="Text">
          <h3 className="cnc-h2">Text</h3>
          <TextEditor where="plate" texts={texts} onChange={setTexts} issues={textIssues} defaultAt={[(source.outline.bbox[0] + source.outline.bbox[2]) / 2, (source.outline.bbox[1] + source.outline.bbox[3]) / 2]} selected={selText} onSelect={setSelText} spotFor={(item, existing) => findTextSpot(item, result?.allowed ?? [], existing, [(source.outline.bbox[0] + source.outline.bbox[2]) / 2, (source.outline.bbox[1] + source.outline.bbox[3]) / 2])} />
        </section>

        <section className="card lt-submit" aria-label="Make the part">
          <label htmlFor="lt-name">Name of the new part</label>
          <input id="lt-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button
            type="button"
            className="primary cnc-go"
            disabled={blocked || submit.isPending || name.trim() === ""}
            onClick={() => submit.mutate({ spec: { version: 1, sourceJobId: source.jobId, params: doc.params, layout: doc.layout }, name: name.trim() })}
          >
            {submit.isPending ? "Sending…" : "Make the lightened part"}
          </button>
          {why && <p className="lt-why" role="status">{why}</p>}
          {submit.error && <p className="cnc-error" role="alert">{friendlyError(submit.error)}</p>}
          <p className="muted cnc-small">You get a STEP file for Onshape, a DXF, the G-code and the spec sheet. The original holes and outline stay exact.</p>
        </section>
      </aside>
    </div>
  );
}
