import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { buildTube, DEFAULT_PLUG_FACES, DEFAULT_TUBE_VENDOR, defaultClampX, defaultTubeSpec, PLUG_HOLE_FROM_END, plugFor, VENDOR_TUBES, vendorFitProblem, vendorTube, vendorTubeFaces, type PlugEnd, type TextItem, type TubeFaceSpec, type TubePattern, type TubeSpec, type VendorTubeId } from "@frckickoff/shared";
import type { TubeFaceName } from "@frckickoff/shared";
import { useTRPC } from "../../../lib/trpc";
import { friendlyError } from "../errors";
import { rememberJob } from "../myJobs";
import { Field } from "./Field";
import { IssueList, StatsPanel } from "./IssueList";
import { CrossSection, FACE_LABEL, TubeIso, TubeStrip } from "./TubeViews";
import { FACE_ORDER, faceWidthOf, copyFaceToAll, moveClamp, snapOddInch } from "./tubeEdit";
import { useFrameValue } from "./useFrameValue";
import { TextEditor } from "./TextEditor";

type Size = "2x1" | "1x1" | "custom";
const PATTERN_LABEL: Record<TubePattern["kind"], string> = {
  grid_holes: "Bolt holes on the 1/2 in grid",
  circles: "Round lightening holes",
  slots: "Slots",
  triangles: "Triangles (truss)",
  diamonds: "Diamonds",
  x_truss: "X-truss",
  chevrons: "Chevrons",
  double_triangles: "Double triangles",
  nested_triangles: "Nested triangles",
  stagger_circles: "Staggered round holes",
  bore_grid: "Bearing bores + grid holes",
};

function defaultPattern(kind: TubePattern["kind"]): TubePattern {
  switch (kind) {
    case "grid_holes": return { kind, diameter: 0.201, rows: 1, every: 1 };
    case "circles": return { kind, diameter: 0.75, pitch: 1.5 };
    case "slots": return { kind, width: 0.5, length: 1.5, pitch: 2.5 };
    case "triangles": return { kind, rib: 0.2, fillet: 0.125, pitch: 1.5 };
    case "diamonds": case "x_truss": case "chevrons": case "double_triangles": return { kind, rib: 0.2, fillet: 0.125, pitch: 1.5 };
    case "nested_triangles": return { kind, rib: 0.2, fillet: 0.125, pitch: 3 };
    case "stagger_circles": return { kind, diameter: 0.5, pitch: 1 };
    case "bore_grid": return { kind, boreDiameter: 1.125, borePitch: 2, holeDiameter: 0.201, rows: 2 };
  }
}

function PatternFields({ pattern, onChange, prefix }: { pattern: TubePattern; onChange: (p: TubePattern) => void; prefix: string }) {
  switch (pattern.kind) {
    case "grid_holes":
      return (
        <>
          <Field label={`${prefix} hole size`} unit="in" value={pattern.diameter} min={0.14} max={0.3} step={0.005} onChange={(v) => onChange({ ...pattern, diameter: v })} hint="0.201 is the #10 clearance size." />
          <Field label={`${prefix} rows across the face`} value={pattern.rows} min={1} max={3} step={1} onChange={(v) => onChange({ ...pattern, rows: Math.round(v) })} />
          <Field label={`${prefix} a hole every`} unit="grid steps of 1/2 in" value={pattern.every} min={1} max={8} step={1} onChange={(v) => onChange({ ...pattern, every: Math.round(v) })} />
        </>
      );
    case "circles":
      return (
        <>
          <Field label={`${prefix} hole size`} unit="in" value={pattern.diameter} min={0.14} max={4} step={0.01} onChange={(v) => onChange({ ...pattern, diameter: v })} />
          <Field label={`${prefix} spacing, centre to centre`} unit="in" value={pattern.pitch} min={0.25} max={24} step={0.05} onChange={(v) => onChange({ ...pattern, pitch: v })} />
        </>
      );
    case "slots":
      return (
        <>
          <Field label={`${prefix} slot width`} unit="in" value={pattern.width} min={0.14} max={4} step={0.01} onChange={(v) => onChange({ ...pattern, width: v })} />
          <Field label={`${prefix} slot length`} unit="in" value={pattern.length} min={0.25} max={24} step={0.05} onChange={(v) => onChange({ ...pattern, length: v })} />
          <Field label={`${prefix} spacing, start to start`} unit="in" value={pattern.pitch} min={0.5} max={36} step={0.05} onChange={(v) => onChange({ ...pattern, pitch: v })} />
        </>
      );
    case "stagger_circles":
      return (
        <>
          <Field label={`${prefix} hole size`} unit="in" value={pattern.diameter} min={0.14} max={2} step={0.01} onChange={(v) => onChange({ ...pattern, diameter: v })} hint="Two rows, alternating either side of the centreline." />
          <Field label={`${prefix} spacing along the tube`} unit="in" value={pattern.pitch} min={0.25} max={24} step={0.05} onChange={(v) => onChange({ ...pattern, pitch: v })} />
        </>
      );
    case "bore_grid":
      return (
        <>
          <Field label={`${prefix} bearing bore`} unit="in" value={pattern.boreDiameter} min={0.5} max={1.5} step={0.005} onChange={(v) => onChange({ ...pattern, boreDiameter: v })} hint="1.125 is the FR8 bearing bore. It does not fit a 1 in face; use bolt holes there." />
          <Field label={`${prefix} bore spacing`} unit="in" value={pattern.borePitch} min={0.5} max={12} step={0.05} onChange={(v) => onChange({ ...pattern, borePitch: v })} />
          <Field label={`${prefix} bolt hole size`} unit="in" value={pattern.holeDiameter} min={0.14} max={0.3} step={0.005} onChange={(v) => onChange({ ...pattern, holeDiameter: v })} />
          <Field label={`${prefix} rows of bolt holes`} value={pattern.rows} min={1} max={3} step={1} onChange={(v) => onChange({ ...pattern, rows: Math.round(v) })} />
        </>
      );
    case "triangles":
    case "diamonds":
    case "x_truss":
    case "chevrons":
    case "double_triangles":
    case "nested_triangles":
      return (
        <>
          {pattern.kind === "chevrons" && <p className="muted cnc-small">Chevrons are the slowest pattern; the picture may lag a moment.</p>}
          {pattern.kind === "nested_triangles" && pattern.pitch < 3.5 && <p className="lt-warn cnc-small" role="alert">Under about 3.5 in the inner pieces get narrower than the 1/8 in bit and drop out. Use 3.5 in or more.</p>}
          <Field label={`${prefix} rib between pockets`} unit="in" value={pattern.rib} min={0.14} max={1} step={0.01} onChange={(v) => onChange({ ...pattern, rib: v })} hint="Never below 0.14 in." />
          <Field label={`${prefix} corner fillet`} unit="in" value={pattern.fillet} min={0.1} max={1} step={0.005} onChange={(v) => onChange({ ...pattern, fillet: v })} hint="Never below 0.10 in." />
          <Field label={`${prefix} ${pattern.kind === "triangles" || pattern.kind === "double_triangles" || pattern.kind === "nested_triangles" ? "triangle" : "bay"} length`} unit="in" value={pattern.pitch} min={0.5} max={24} step={0.05} onChange={(v) => onChange({ ...pattern, pitch: v })} />
        </>
      );
  }
}

export function TubeGenerator() {
  const trpc = useTRPC();
  const navigate = useNavigate();
  const [size, setSize] = useState<Size>("2x1");
  const [spec, setSpec] = useState<TubeSpec>(() => defaultTubeSpec("2x1", 30));
  const [active, setActive] = useState<TubeFaceName>(() => spec.faces[0]?.face ?? "top");
  const [yaw, setYaw] = useState(0);
  const clampsTouched = useRef(false);

  const { value: result, error: genError } = useFrameValue(spec, buildTube);

  /** Replace the spec; unless the student moved the clamps, they follow the faces and the length. */
  function update(next: TubeSpec) {
    let clampX = next.clampX.map((x) => snapOddInch(x, next.length));
    if (!clampsTouched.current) {
      try {
        clampX = defaultClampX(next.length, next.faces);
      } catch (e) {
        // keep the old clamps: the generator's error already shows in the problem list
        console.warn("defaultClampX failed", e);
      }
    }
    setSpec({ ...next, clampX });
  }

  function chooseSize(s: Size) {
    setSize(s);
    if (s === "custom") return;
    const base = defaultTubeSpec(s, spec.length);
    update({ ...spec, width: base.width, height: base.height, wall: base.wall });
  }

  const faceSet = new Set(spec.faces.map((f) => f.face));
  function toggleFace(face: TubeFaceName, on: boolean) {
    if (!on) {
      if (spec.faces.length <= 1) return;
      const faces = spec.faces.filter((f) => f.face !== face);
      update({ ...spec, vendorPreset: undefined, faces });
      if (active === face) setActive(faces[0]?.face ?? "top");
      return;
    }
    const donor: TubeFaceSpec | undefined = spec.faces.find((f) => f.face === active) ?? spec.faces[0];
    const fresh: TubeFaceSpec = donor ? { ...donor, texts: undefined, face } : { face, pattern: defaultPattern("grid_holes"), startOffset: 1, endOffset: 1, edgeMargin: 0.25 };
    update({ ...spec, vendorPreset: undefined, faces: [...spec.faces, fresh].sort((a, b) => FACE_ORDER.indexOf(a.face) - FACE_ORDER.indexOf(b.face)) });
    setActive(face);
  }

  const activeFace = spec.faces.find((f) => f.face === active) ?? spec.faces[0];
  function patchFace(patch: Partial<TubeFaceSpec>) {
    if (!activeFace) return;
    update({ ...spec, vendorPreset: undefined, faces: spec.faces.map((f) => (f.face === activeFace.face ? { ...f, ...patch } : f)) });
  }

  const { data: settings } = useQuery(trpc.cnc.settings.get.queryOptions());
  const [selText, setSelText] = useState<{ face: TubeFaceName; index: number } | null>(null);
  const vendor: VendorTubeId | "" = spec.vendorPreset ?? "";
  function moveText(face: TubeFaceName, index: number, at: [number, number]) {
    setSpec((s) => ({ ...s, faces: s.faces.map((f) => (f.face === face ? { ...f, texts: (f.texts ?? []).map((t, k) => (k === index ? { ...t, at } : t)) } : f)) }));
  }
  function pickVendor(id: VendorTubeId | "") {
    if (id === "") {
      setSpec((s) => ({ ...s, vendorPreset: undefined }));
      return;
    }
    const v = vendorTube(id);
    let base = spec;
    // a vendor that only makes some sizes / walls moves the tube to one it makes
    if (vendorFitProblem(id, base) !== null) {
      if (v.sizes && !v.sizes.some((z) => Math.abs(z.width - base.width) < 0.01 && Math.abs(z.height - base.height) < 0.01)) {
        const first = v.sizes[0]!;
        base = { ...base, width: first.width, height: first.height };
        setSize(first.width === 2 && first.height === 1 ? "2x1" : "custom");
      }
      if (v.walls && !v.walls.some((w) => Math.abs(w - base.wall) < 0.0006)) base = { ...base, wall: v.walls[0]! };
    }
    // the vendor layout covers all four faces; texts already on a face stay (vendorTubeFaces keeps them)
    const faces = vendorTubeFaces(id, base);
    update({ ...base, faces, vendorPreset: id });
    setActive(faces[0]?.face ?? "top");
  }
  const teamVendor: VendorTubeId = settings?.tubeVendor ?? DEFAULT_TUBE_VENDOR;
  const appliedTeam = useRef(false);
  useEffect(() => {
    // first load: the team's vendor (a mentor setting) fills the faces, once, unless the student already changed something
    if (!settings || appliedTeam.current) return;
    appliedTeam.current = true;
    pickVendor(settings.tubeVendor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);
  function patchPlug(end: "start" | "end", patch: Partial<PlugEnd> | null) {
    const cur: PlugEnd = spec.plugs?.[end] ?? { on: false, faces: [...DEFAULT_PLUG_FACES], bolts: 2 };
    const next = patch === null ? undefined : { ...cur, ...patch };
    setSpec((sp) => ({ ...sp, plugs: { ...sp.plugs, [end]: next } }));
  }
  const vendorInfo = vendor ? vendorTube(vendor) : null;
  const faceTexts: TextItem[] = activeFace?.texts ?? [];
  const faceTextIssues = (result?.issues ?? []).filter((i) => (i.code.startsWith("text_") || i.code === "floor_thin") && (!i.face || i.face === activeFace?.face));

  const submit = useMutation(
    trpc.cnc.tube.submit.mutationOptions({
      onSuccess: ({ id }) => {
        rememberJob(id);
        navigate(`/cnc/job/${id}`);
      },
    }),
  );
  const errors = (result?.issues ?? []).filter((i) => i.severity === "error");
  const blocked = !result || errors.length > 0 || genError !== null || spec.name.trim() === "";
  const why = genError ? genError : !result ? "Working out the pattern…" : errors.length > 0 ? `Fix the ${errors.length} red ${errors.length === 1 ? "problem" : "problems"} first.` : spec.name.trim() === "" ? "Give the part a name." : null;

  useEffect(() => {
    document.title = "Tube pattern · CNC";
  }, []);

  return (
    <div className="lt-page lt-tube">
      <div className="lt-main lt-tube-main">
        <div className="lt-sticky">
        <section className="card" aria-label="3D preview">
          <div className="lt-preview-head">
            <h3 className="cnc-h2">Preview</h3>
            <div className="lt-seg" role="group" aria-label="Turn the tube">
              <button type="button" onClick={() => setYaw((y) => (y + 270) % 360)} aria-label="Turn the tube 90 degrees left">⟲ Turn 90°</button>
              <button type="button" onClick={() => setYaw((y) => (y + 90) % 360)} aria-label="Turn the tube 90 degrees right">Turn 90° ⟳</button>
            </div>
          </div>
          <TubeIso spec={spec} result={result} yaw={yaw} />
        </section>
        <section className="card" aria-label="Unfolded faces">
          <h3 className="cnc-h2">Faces unfolded</h3>
          <p className="muted cnc-small">Each strip is one face seen from outside. Yellow bands are the solid ends. The grey triangles show where the side clamps go, for setup only: clamps press the tube's sides, so the whole top face is cut. Drag a marker to move a clamp; they snap to odd whole inches. Drag a yellow square to move a text.</p>
          <TubeStrip spec={spec} result={result} onClamps={(c) => { clampsTouched.current = true; setSpec({ ...spec, clampX: c }); }} onTextMove={moveText} selectedText={selText} onTextSelect={(t) => { setSelText(t); if (t) setActive(t.face); }} />
          <div className="lt-clamp-row">
            <span className="muted cnc-small">Clamps at {spec.clampX.join(", ")} in from the start end.</span>
            <button type="button" disabled={spec.clampX.length >= 3} onClick={() => {
              clampsTouched.current = true;
              const free = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 43, 45].filter((x) => x < spec.length && !spec.clampX.includes(x)).sort((a, b) => Math.abs(a - spec.length / 2) - Math.abs(b - spec.length / 2))[0];
              if (free !== undefined) setSpec({ ...spec, clampX: moveClamp([...spec.clampX, free], spec.clampX.length, free, spec.length) });
            }}>Add a clamp</button>
            <button type="button" disabled={spec.clampX.length <= 2} onClick={() => { clampsTouched.current = true; setSpec({ ...spec, clampX: spec.clampX.slice(0, -1) }); }}>Remove a clamp</button>
            <button type="button" onClick={() => { clampsTouched.current = false; update(spec); }}>Reset clamps</button>
          </div>
        </section>
        </div>
        {result && result.flipOrder.length > 0 && (
          <section className="card lt-flip" aria-label="Run order">
            <h3 className="cnc-h2">Run order on the machine</h3>
            <ol className="lt-flip-list">
              {result.flipOrder.map((s, i) => (
                <li key={`${s.face}${s.farEnd ? "-far" : ""}`}>
                  <span className="lt-flip-n">{i + 1}</span>
                  <div><strong>{FACE_LABEL[s.face]} face{s.farEnd ? ", far end (after the end-swap)" : ""}</strong>{s.minutes !== undefined && <span className="lt-flip-time"> about {fmtMinutes(s.minutes)}</span>}<p>{s.instruction}</p></div>
                </li>
              ))}
            </ol>
            <p className="muted cnc-small">Times are estimates for the cutting only (holes and cutouts at the set feeds), before setup and flipping. Text is not included. Build the job for the exact time per program, worked out from the real G-code.</p>
          </section>
        )}
      </div>

      <aside className="lt-side">
        <section className="card" aria-label="Live numbers">
          <h3 className="cnc-h2">Live numbers</h3>
          <StatsPanel stats={result?.stats ?? null} thin />
        </section>
        <section className="card" aria-label="Problems">
          <h3 className="cnc-h2">Problems and notes</h3>
          {genError && <p className="cnc-error" role="alert">{genError}</p>}
          <IssueList issues={result?.issues ?? []} />
        </section>

        <section className="card" aria-label="Tube">
          <h3 className="cnc-h2">Tube</h3>
          <div className="lt-seg" role="radiogroup" aria-label="Tube size">
            {(["2x1", "1x1", "custom"] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={size === s} aria-pressed={size === s} onClick={() => chooseSize(s)}>{s === "custom" ? "Custom" : `${s.replace("x", " × ")} in`}</button>
            ))}
          </div>
          {size === "custom" && (
            <>
              <Field label="Width (top and bottom faces)" unit="in" value={spec.width} min={0.5} max={2} step={0.01} onChange={(v) => update({ ...spec, width: v })} />
              <Field label="Height (front and back faces)" unit="in" value={spec.height} min={0.5} max={2} step={0.01} onChange={(v) => update({ ...spec, height: v })} />
              <Field label="Wall" unit="in" value={spec.wall} min={0.04} max={0.25} step={0.005} onChange={(v) => update({ ...spec, wall: v })} />
            </>
          )}
          <Field label="Length" unit="in" value={spec.length} min={2} max={47} step={0.25} onChange={(v) => update({ ...spec, length: v })} hint="The tube jig holds up to 47 in." />
          <label htmlFor="lt-tname">Name</label>
          <input id="lt-tname" value={spec.name} maxLength={60} onChange={(e) => setSpec({ ...spec, name: e.target.value })} />
          <CrossSection spec={spec} />
        </section>

        <section className="card" aria-label="Faces">
          <h3 className="cnc-h2">Faces to cut</h3>
          <div className="lt-faces">
            {FACE_ORDER.map((f) => (
              <label key={f} className="cnc-check">
                <input type="checkbox" checked={faceSet.has(f)} disabled={faceSet.has(f) && spec.faces.length === 1} onChange={(e) => toggleFace(f, e.target.checked)} /> {FACE_LABEL[f]}
              </label>
            ))}
          </div>
          <div className="tabs" role="tablist" aria-label="Face settings">
            {spec.faces.map((f) => (
              <button key={f.face} type="button" role="tab" aria-selected={f.face === activeFace?.face} className={f.face === activeFace?.face ? "active" : ""} onClick={() => setActive(f.face)}>{FACE_LABEL[f.face]}</button>
            ))}
          </div>
          {activeFace && (
            <div role="tabpanel" aria-label={`${FACE_LABEL[activeFace.face]} face settings`}>
              <label htmlFor="lt-vendor">Tube vendor</label>
              <select id="lt-vendor" value={vendor} onChange={(e) => pickVendor(e.target.value as VendorTubeId | "")}>
                {vendor === "" && <option value="">Custom (you edited a face)</option>}
                {VENDOR_TUBES.map((v) => <option key={v.id} value={v.id}>{v.label}{v.id === teamVendor ? " (team default)" : ""}</option>)}
              </select>
              <p className="muted cnc-small">The team's vendor is a mentor setting. Choosing one here changes only this job and fills all four faces with that vendor's holes.</p>
              {vendorInfo && (
                <div className="lt-vendor-note cnc-small" role="note">
                  <p><strong>{vendorInfo.vendor}.</strong> {vendorInfo.measured ? "Measured from the vendor drawing." : "These numbers are NOT measured. Check a real tube before you cut:"}</p>
                  <ul>{vendorInfo.unverified.map((u) => <li key={u}>Not confirmed: {u}</li>)}</ul>
                  <p className="muted">Known: {vendorInfo.known.join("; ")}.</p>
                </div>
              )}
              <label htmlFor="lt-pat">Pattern</label>
              <select id="lt-pat" value={activeFace.pattern.kind} onChange={(e) => {
                const k = e.target.value;
                if (k in PATTERN_LABEL) patchFace({ pattern: defaultPattern(k as TubePattern["kind"]) });
              }}>
                {(Object.keys(PATTERN_LABEL) as TubePattern["kind"][]).map((k) => <option key={k} value={k}>{PATTERN_LABEL[k]}</option>)}
              </select>
              <PatternFields pattern={activeFace.pattern} prefix="" onChange={(pattern) => patchFace({ pattern })} />
              <Field label="From the start end" unit="in" value={activeFace.startOffset} min={0} max={48} step={0.25} onChange={(v) => patchFace({ startOffset: v })} hint="Solid tube before the first feature (the end against the jig stop)." />
              <Field label="From the far end" unit="in" value={activeFace.endOffset} min={0} max={48} step={0.25} onChange={(v) => patchFace({ endOffset: v })} hint="Solid tube after the last feature." />
              <Field label="Edge margin" unit="in" value={activeFace.edgeMargin} min={0.125} max={1} step={0.005} onChange={(v) => patchFace({ edgeMargin: v })} hint="Clear distance from the rounded corners." />
              <h4 className="lt-subh">Text on the {FACE_LABEL[activeFace.face].toLowerCase()} face</h4>
              <p className="muted cnc-small">Text can be engraved (a shallow carve, 0.01 to 0.03 in deep) or cut through the wall. New text starts centred on the face. "Along" reads along the tube, "across" is turned 90 degrees.</p>
              <TextEditor
                where={`tube-${activeFace.face}`}
                tube
                wall={spec.wall}
                texts={faceTexts}
                onChange={(t) => patchFace({ texts: t.length > 0 ? t : undefined })}
                issues={faceTextIssues}
                defaultAt={[spec.length / 2, faceWidthOf(spec, activeFace.face) / 2]}
               
                selected={selText?.face === activeFace.face ? selText.index : null}
                onSelect={(i) => setSelText(i === null ? null : { face: activeFace.face, index: i })}
              />
              <button type="button" disabled={spec.faces.length < 2} onClick={() => update({ ...spec, faces: copyFaceToAll(spec.faces, activeFace.face) })}>Copy the {FACE_LABEL[activeFace.face].toLowerCase()} face settings to all faces</button>
            </div>
          )}
        </section>

        <section className="card lt-plugs" aria-label="Tube plugs">
          <h3 className="cnc-h2">Tube plug holes</h3>
          {(() => {
            const plug = plugFor(spec.width, spec.height, spec.wall);
            return plug ? (
              <p className="muted cnc-small">Bolt holes for the WCP tube plug {plug.part} (#10-32), {PLUG_HOLE_FROM_END} in from the tube end. The spacing is measured from the WCP STEP file; that the plug sits flush with the tube end is an assumption.</p>
            ) : (
              <p className="lt-warn cnc-small" role="status">WCP makes no tube plug for a {spec.width} x {spec.height} in tube, so plug holes are not available.</p>
            );
          })()}
          {(["start", "end"] as const).map((end) => {
            const p = spec.plugs?.[end];
            const on = p?.on ?? false;
            const faces = p?.faces ?? [...DEFAULT_PLUG_FACES];
            return (
              <fieldset className="lt-plug-end" key={end}>
                <legend>{end === "start" ? "Start end (against the jig stop)" : "Far end"}</legend>
                <label className="cnc-check"><input type="checkbox" checked={on} onChange={(e) => patchPlug(end, { on: e.target.checked })} /> Plug holes at this end</label>
                {on && (
                  <>
                    <div className="lt-faces" role="group" aria-label={`${end} end plug faces`}>
                      {FACE_ORDER.map((f) => (
                        <label key={f} className="cnc-check">
                          <input type="checkbox" checked={faces.includes(f)} disabled={faces.includes(f) && faces.length === 1} onChange={(e) => patchPlug(end, { faces: e.target.checked ? [...faces, f] : faces.filter((x) => x !== f) })} /> {FACE_LABEL[f]}
                        </label>
                      ))}
                    </div>
                    <div className="lt-seg" role="radiogroup" aria-label={`${end} end bolts per face`}>
                      {([1, 2] as const).map((n) => (
                        <button key={n} type="button" role="radio" aria-checked={(p?.bolts ?? 2) === n} aria-pressed={(p?.bolts ?? 2) === n} onClick={() => patchPlug(end, { bolts: n })}>{n} bolt{n === 1 ? "" : "s"} per face</button>
                      ))}
                    </div>
                  </>
                )}
              </fieldset>
            );
          })}
        </section>

        <section className="card lt-submit" aria-label="Make the programs">
          <button type="button" className="primary cnc-go" disabled={blocked || submit.isPending} onClick={() => submit.mutate({ spec })}>
            {submit.isPending ? "Sending…" : "Make the programs"}
          </button>
          {why && <p className="lt-why" role="status">{why}</p>}
          {submit.error && <p className="cnc-error" role="alert">{friendlyError(submit.error)}</p>}
          <p className="muted cnc-small">You get one G-code program per face, in the order shown, plus a STEP file for Onshape and the spec sheet.</p>
        </section>
      </aside>
    </div>
  );
}

/** "about 12 min" / "1 h 05 min" for the run order. */
function fmtMinutes(m: number): string {
  if (m < 1) return "under 1 min";
  const r = Math.round(m);
  return r < 60 ? `${r} min` : `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, "0")} min`;
}
