import { useMemo, useRef, useState } from "react";
import {
  BLOCK_NAMES,
  BLOCK_TYPES,
  DEFAULT_LIMITS,
  MAX_CONCEPTS,
  TEMPLATES,
  checkPose,
  newBlock,
  rangeProblems,
  readSketch,
  sketchLayers,
  toSvg,
  type Block,
  type BlockType,
  type Concept,
  type Limits,
  type Pose,
  type SketchView,
} from "@frckickoff/shared";
import { useSetupField, useSetupScope } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked } from "../features/calc/CalcShell";
import { SketchCanvas } from "../features/sketch/SketchCanvas";
import { BlockPanel } from "../features/sketch/BlockPanel";
import { exportSketch } from "../features/sketch/exporters";
import "../features/sketch/sketch.css";

export function SketchPage() {
  return (
    <CalcShell
      tool="sketch"
      urlSync={false}
      title="Concept sketcher"
      lede="Rough out a robot idea to scale: add mechanisms, drag them, flip between poses, check the rule lines and tipping, then export a starting sketch for CAD. All sizes in inches."
    >
      <Sketcher />
    </CalcShell>
  );
}

const uid = (taken: string[], prefix: string) => {
  for (let i = 1; ; i++) if (!taken.includes(`${prefix}${i}`)) return `${prefix}${i}`;
};

function Sketcher() {
  const { values } = useSetupScope();
  const [, setConcepts] = useSetupField<Concept[]>("concepts", []);
  const [, setLimits] = useSetupField<Limits>("limits", DEFAULT_LIMITS);
  const [activeId, setActive] = useSetupField("active", "c1");
  const [poseId, setPoseId] = useSetupField("pose", "stow");
  const [selected, setSelected] = useState<string | null>(null);
  const [snap, setSnap] = useState(0.5);
  const [view, setView] = useState<SketchView>("side");
  const [exportError, setExportError] = useState<string | null>(null);

  const sketch = useMemo(() => readSketch(values["concepts"], values["limits"]), [values]);
  const { concepts, limits } = sketch;
  const concept = concepts.find((c) => c.id === activeId) ?? concepts[0]!;
  const pose = concept.poses.find((p) => p.id === poseId) ?? concept.poses[0]!;
  const block = concept.blocks.find((b) => b.id === selected) ?? null;

  // Undo: snapshots of all concepts; quick successive edits (typing) count as one step.
  const history = useRef<Concept[][]>([]);
  const lastPush = useRef(0);
  const conceptsRef = useRef(concepts);
  conceptsRef.current = concepts;
  const remember = (force = false) => {
    const now = Date.now();
    if (force || now - lastPush.current > 700) {
      history.current.push(conceptsRef.current);
      if (history.current.length > 60) history.current.shift();
    }
    lastPush.current = now;
  };
  const write = (next: Concept[]) => {
    conceptsRef.current = next;
    setConcepts(next);
  };
  const edit = (fn: (c: Concept) => Concept) => {
    remember();
    write(conceptsRef.current.map((c) => (c.id === concept.id ? fn(c) : c)));
  };
  const patchBlock = (id: string, patch: Partial<Block>) => edit((c) => ({ ...c, blocks: c.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  const setPoseValue = (id: string, v: number) => edit((c) => ({ ...c, poses: c.poses.map((p) => (p.id === pose.id ? { ...p, values: { ...p.values, [id]: v } } : p)) }));
  const patchFrame = (patch: Partial<Concept["frame"]>) => edit((c) => ({ ...c, frame: { ...c.frame, ...patch } }));

  const addBlock = (type: BlockType) => {
    if (concept.blocks.length >= 20) return;
    const id = uid(concept.blocks.map((b) => b.id), type[0]!);
    const same = concept.blocks.filter((b) => b.type === type).length;
    edit((c) => ({ ...c, blocks: [...c.blocks, newBlock(type, id, same ? { name: `${BLOCK_NAMES[type]} ${same + 1}` } : {})] }));
    setSelected(id);
  };
  const duplicateBlock = (b: Block) => {
    const id = uid(concept.blocks.map((x) => x.id), b.type[0]!);
    edit((c) => ({
      ...c,
      blocks: [...c.blocks, { ...b, id, name: `${b.name} copy`.slice(0, 40), x: b.x + 3, stowX: b.stowX + 3 }],
      poses: c.poses.map((p) => (p.values[b.id] === undefined ? p : { ...p, values: { ...p.values, [id]: p.values[b.id]! } })),
    }));
    setSelected(id);
  };
  const deleteBlock = (id: string) => {
    edit((c) => ({
      ...c,
      blocks: c.blocks.filter((b) => b.id !== id).map((b) => (b.mount === id ? { ...b, mount: "" } : b)),
      poses: c.poses.map((p) => ({ ...p, values: Object.fromEntries(Object.entries(p.values).filter(([k]) => k !== id)) })),
    }));
    setSelected(null);
  };

  const addPose = () => {
    const id = uid(concept.poses.map((p) => p.id), "pose");
    edit((c) => ({ ...c, poses: [...c.poses, { id, name: `Pose ${c.poses.length + 1}`, values: { ...pose.values } }] }));
    setPoseId(id);
  };

  const duplicateConcept = () => {
    if (concepts.length >= MAX_CONCEPTS) return;
    const id = uid(concepts.map((c) => c.id), "c");
    remember(true);
    write([...conceptsRef.current, { ...concept, id, name: `${concept.name} (copy)`.slice(0, 40) }]);
    setActive(id);
  };
  const deleteConcept = () => {
    if (concepts.length < 2 || !window.confirm(`Delete "${concept.name}" from this sketch?`)) return;
    remember(true);
    const next = conceptsRef.current.filter((c) => c.id !== concept.id);
    write(next);
    setActive(next[0]!.id);
    setSelected(null);
  };
  const undo = () => {
    const prev = history.current.pop();
    if (prev) write(prev);
    lastPush.current = 0;
  };

  const check = checkPose(concept, limits, pose, pose.id === concept.poses[0]!.id);
  const range = rangeProblems(concept, limits);
  const doExport = (kind: "svg" | "dxf" | "png") => {
    setExportError(null);
    exportSketch(kind, concept, limits, pose, view).catch((e: unknown) => setExportError(e instanceof Error ? e.message : String(e)));
  };

  return (
    <div className="sk-root">
      <div className="sk-bar">
        <span className="label">Concepts</span>
        {concepts.map((c) => (
          <button key={c.id} className={c.id === concept.id ? "on" : ""} aria-pressed={c.id === concept.id} onClick={() => { setActive(c.id); setSelected(null); }}>
            {c.name || "Unnamed"}
          </button>
        ))}
        <button disabled={concepts.length >= MAX_CONCEPTS} onClick={duplicateConcept}>
          Duplicate to try a change
        </button>
        <input type="text" aria-label="Concept name" maxLength={40} value={concept.name} onChange={(e) => edit((c) => ({ ...c, name: e.target.value }))} />
        {concepts.length > 1 && <button onClick={deleteConcept}>Delete concept</button>}
      </div>

      <div className="sk-bar">
        <span className="label">Pose</span>
        {concept.poses.map((p) => (
          <button key={p.id} className={p.id === pose.id ? "on" : ""} aria-pressed={p.id === pose.id} onClick={() => setPoseId(p.id)}>
            {p.name || "Unnamed"}
          </button>
        ))}
        <button disabled={concept.poses.length >= 10} onClick={addPose}>
          + Pose
        </button>
        <input type="text" aria-label="Pose name" maxLength={30} value={pose.name} onChange={(e) => edit((c) => ({ ...c, poses: c.poses.map((p: Pose) => (p.id === pose.id ? { ...p, name: e.target.value } : p)) }))} />
        {concept.poses.length > 1 && (
          <button onClick={() => edit((c) => ({ ...c, poses: c.poses.filter((p) => p.id !== pose.id) }))}>Delete pose</button>
        )}
      </div>

      <div className="sk-bar">
        <span className="label">Add</span>
        {BLOCK_TYPES.map((t) => (
          <button key={t} onClick={() => addBlock(t)}>
            {BLOCK_NAMES[t]}
          </button>
        ))}
      </div>

      {concept.blocks.length === 0 && (
        <div className="sk-bar">
          <span className="label">Or start from</span>
          {TEMPLATES.map((t) => (
            <button key={t.id} onClick={() => { edit((c) => t.build(c)); setPoseId("stow"); }}>
              {t.label}
            </button>
          ))}
          <span className="calc-hint">Generic shapes to edit. Height limits decide whether an elevator is even allowed.</span>
        </div>
      )}

      <div className="sk-main">
        <div>
          <div className="sk-bar">
            <button className={view === "side" ? "on" : ""} aria-pressed={view === "side"} onClick={() => setView("side")}>
              Side view (front is right)
            </button>
            <button className={view === "top" ? "on" : ""} aria-pressed={view === "top"} onClick={() => setView("top")}>
              Top view
            </button>
            <span className="label">Snap</span>
            <select aria-label="Snap" value={snap} onChange={(e) => setSnap(Number(e.target.value))}>
              <option value={0.25}>1/4 in</option>
              <option value={0.5}>1/2 in</option>
              <option value={1}>1 in</option>
            </select>
            <button disabled={history.current.length === 0} onClick={undo}>
              Undo
            </button>
          </div>
          <SketchCanvas concept={concept} limits={limits} pose={pose} view={view} selected={selected} snap={snap} edits={{ select: setSelected, begin: () => remember(true), patchBlock, setPoseValue }} />
          <p className="calc-hint">
            Drag a part to move it. Drag the orange dot to raise an elevator or swing an arm (this changes the current pose). Grid: 6 in or 1 ft. On a phone, tap a part first,
            then drag it or use the arrows.
          </p>

          <div className="card">
            <h3>This pose: {pose.name}</h3>
            {check.problems.map((p) => (
              <Notice key={p} tone="bad">{p}</Notice>
            ))}
            {range.map((p) => (
              <Notice key={p} tone="warn">{p}</Notice>
            ))}
            {check.tipHint && <Notice tone={check.weight.tipAccelG < 0.6 ? "bad" : "warn"}>{check.tipHint}</Notice>}
            {check.problems.length === 0 && range.length === 0 && <Notice tone="good">No rule line is broken (against the limits set on this page).</Notice>}
            <div className="calc-stats">
              <Stat label="Height" value={`${check.heightIn.toFixed(1)} in`} />
              <Stat label="Past the frame: front / back / side" value={`${check.frontIn.toFixed(1)} / ${check.backIn.toFixed(1)} / ${check.sideIn.toFixed(1)} in`} />
              <Stat label="Rough weight" value={`${check.weight.totalLb.toFixed(0)} lb`} sub="no battery or bumpers" />
              <Stat label="Centre of gravity" value={`${check.weight.cgZIn.toFixed(1)} in up`} sub={`${check.weight.cgXIn.toFixed(1)} in forward of centre`} />
              <Stat label="Tips at" value={`${Math.max(0, check.weight.tipAccelG).toFixed(2)} g`} sub={check.weight.worst.direction} />
            </div>
          </div>
        </div>

        <aside className="card sk-panel" aria-label="Settings for the selected part">
          {block ? (
            <>
              <h3>{BLOCK_NAMES[block.type]}</h3>
              <BlockPanel concept={concept} block={block} pose={pose} snap={snap} onPatch={(p) => patchBlock(block.id, p)} onPoseValue={(v) => setPoseValue(block.id, v)} onDuplicate={() => duplicateBlock(block)} onDelete={() => deleteBlock(block.id)} />
              <p style={{ marginTop: 10 }}>
                <button onClick={() => setSelected(null)}>Done: show frame and limits</button>
              </p>
            </>
          ) : (
            <>
              {concept.blocks.length > 0 && (
                <div className="field">
                  <label>Select a part</label>
                  <select value="" onChange={(e) => setSelected(e.target.value || null)}>
                    <option value="">Frame and limits (shown below)</option>
                    {concept.blocks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <h3>Drivebase</h3>
              <div className="field-row">
                <NumField label="Frame length (in)" value={concept.frame.lengthIn} onChange={(v) => patchFrame({ lengthIn: v })} step={0.5} min={10} max={60} />
                <NumField label="Frame width (in)" value={concept.frame.widthIn} onChange={(v) => patchFrame({ widthIn: v })} step={0.5} min={10} max={60} />
                <NumField label="Bumper thickness (in)" value={concept.frame.bumperIn} onChange={(v) => patchFrame({ bumperIn: v })} step={0.25} min={0} max={6} />
                <NumField label="Bumper bottom (in)" value={concept.frame.bumperBottomIn} onChange={(v) => patchFrame({ bumperBottomIn: v })} step={0.25} min={0} max={10} />
                <NumField label="Wheel size (in)" value={concept.frame.wheelDiaIn} onChange={(v) => patchFrame({ wheelDiaIn: v })} step={0.25} min={1} max={8} />
                <NumField label="Wheel inset (in)" value={concept.frame.wheelInsetIn} onChange={(v) => patchFrame({ wheelInsetIn: v })} step={0.25} min={0} max={12} />
                <NumField label="Drivebase weight (lb)" value={concept.frame.weightLb} onChange={(v) => patchFrame({ weightLb: v })} step={1} min={0} max={150} />
              </div>
              <h3>Rule limits</h3>
              <Notice tone="warn">
                {limits.maxHeightIn === DEFAULT_LIMITS.maxHeightIn && limits.maxExtensionIn === DEFAULT_LIMITS.maxExtensionIn && limits.weightLb === DEFAULT_LIMITS.weightLb
                  ? "2026 limits shown. Set these from the 2027 manual on Jan 9."
                  : "These limits were changed from the 2026 ones. Check them against the 2027 manual (out Jan 9)."}
              </Notice>
              <div className="calc-linkrow" style={{ marginBottom: 10 }}>
                <button onClick={() => setLimits(DEFAULT_LIMITS)}>Use 2026: 30 high, 12 out</button>
              </div>
              <div className="field-row">
                <NumField label="Max height (in)" value={limits.maxHeightIn} onChange={(v) => setLimits({ ...limits, maxHeightIn: v })} step={1} min={10} max={120} />
                <NumField label="Max past frame (in)" value={limits.maxExtensionIn} onChange={(v) => setLimits({ ...limits, maxExtensionIn: v })} step={1} min={0} max={60} />
                <NumField label="Weight limit (lb)" value={limits.weightLb} onChange={(v) => setLimits({ ...limits, weightLb: v })} step={1} min={30} max={200} />
              </div>
            </>
          )}
        </aside>
      </div>

      <h2>Export for CAD</h2>
      <div className="card">
        <p>
          Exports the <strong>{view}</strong> view of <strong>{concept.name}</strong> in pose <strong>{pose.name}</strong>, full size in inches.
        </p>
        <div className="calc-linkrow">
          <button className="primary" onClick={() => doExport("dxf")}>DXF (for Onshape)</button>
          <button onClick={() => doExport("svg")}>SVG</button>
          <button onClick={() => doExport("png")}>PNG</button>
          <button onClick={() => window.print()}>Print</button>
        </div>
        {exportError && <Notice tone="bad">{exportError}</Notice>}
        <p className="calc-hint">
          In Onshape: import the DXF into the Part Studio, open a sketch on the Right plane (side view) or Top plane, use "Insert DXF or DWG", choose inches. It has not yet been
          tried in Onshape, so check one dimension after importing. Layers: FRAME, LIMITS, one per mechanism, PIVOTS, DIMENSIONS. Dimensions are drawn lines and text, not live CAD
          dimensions.
        </p>
      </div>

      <h2>Concepts side by side</h2>
      <div className="sk-compare">
        {concepts.map((c) => {
          const p = c.poses.find((x) => x.id === pose.id) ?? c.poses[0]!;
          const k = checkPose(c, limits, p, p.id === c.poses[0]!.id);
          const setNote = (patch: Partial<Concept>) => {
            remember();
            write(conceptsRef.current.map((x) => (x.id === c.id ? { ...x, ...patch } : x)));
          };
          return (
            <div className="card" key={c.id}>
              <h3>{c.name}</h3>
              <SketchCanvas concept={c} limits={limits} pose={p} view="side" selected={null} snap={snap} />
              <p className="muted">
                {p.name}: {k.heightIn.toFixed(0)} in high, {Math.max(k.frontIn, k.backIn).toFixed(0)} in out, {k.weight.totalLb.toFixed(0)} lb, tips at {Math.max(0, k.weight.tipAccelG).toFixed(2)} g.{" "}
                {k.problems.length ? `${k.problems.length} rule problem(s).` : "No rule problems."}
              </p>
              <div className="field">
                <label>Pros</label>
                <textarea rows={3} maxLength={500} value={c.pros} onChange={(e) => setNote({ pros: e.target.value })} />
              </div>
              <div className="field">
                <label>Cons</label>
                <textarea rows={3} maxLength={500} value={c.cons} onChange={(e) => setNote({ cons: e.target.value })} />
              </div>
              {c.id !== concept.id && (
                <button onClick={() => { setActive(c.id); setSelected(null); window.scrollTo({ top: 0 }); }}>Edit this one</button>
              )}
            </div>
          );
        })}
      </div>

      <HowWorked>
        <Assumptions>
          <li>Side view: forward is to the right. Mechanisms are simple outlines, not parts; leave room for bearings, belts, wiring and structure.</li>
          <li>Extension is measured past the frame perimeter (bumpers do not count). Height is from the carpet.</li>
          <li>The range check moves one mechanism through its travel with the others held at each named pose. Two mechanisms moving at once can still collide or break a limit.</li>
          <li>Nothing checks whether parts hit each other.</li>
          <li>Centre of gravity adds up the weights typed in, each at one point. Tipping assumes wheel contacts at the inset and a rigid robot on flat carpet.</li>
          <li>A block on an arm moves with the tip but does not rotate with it.</li>
        </Assumptions>
      </HowWorked>

      <div className="sk-print">
        <h2>
          {concept.name}: {pose.name}
        </h2>
        {(["side", "top"] as const).map((v) => (
          <div key={v} dangerouslySetInnerHTML={{ __html: toSvg(sketchLayers(concept, limits, pose, v), v) }} />
        ))}
        <p>
          Height {check.heightIn.toFixed(1)} in, past frame {check.frontIn.toFixed(1)} in front and {check.backIn.toFixed(1)} in back, about {check.weight.totalLb.toFixed(0)} lb. Inches; not to scale on paper.
        </p>
        <p>Pros: {concept.pros || "-"}</p>
        <p>Cons: {concept.cons || "-"}</p>
      </div>
    </div>
  );
}
