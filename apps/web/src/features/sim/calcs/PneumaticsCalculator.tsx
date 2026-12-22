import { useMemo } from "react";
import { cylinderResult, tankResult, IN3_PER_LITER } from "@frckickoff/shared";
import { useSetupField } from "../setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "./parts";

export function PneumaticsCalculator() {
  const [boreIn, setBoreIn] = useSetupField("boreIn", 1.5);
  const [rodIn, setRodIn] = useSetupField("rodIn", 0.5);
  const [strokeIn, setStrokeIn] = useSetupField("strokeIn", 6);
  const [workingPsi, setWorkingPsi] = useSetupField("workingPsi", 60);
  const [doubleActing, setDoubleActing] = useSetupField("doubleActing", true);
  const [deadMl, setDeadMl] = useSetupField("deadMl", 10);
  const [numCylinders, setNumCylinders] = useSetupField("numCylinders", 1);
  const [numTanks, setNumTanks] = useSetupField("numTanks", 4);
  const [tankL, setTankL] = useSetupField("tankL", 0.574);
  const [storagePsi, setStoragePsi] = useSetupField("storagePsi", 120);
  const [compLpm, setCompLpm] = useSetupField("compLpm", 0);
  const [matchS, setMatchS] = useSetupField("matchS", 150);
  const [loadLb, setLoadLb] = useSetupField("loadLb", 0);

  const cyl = useMemo(
    () => cylinderResult({ boreIn, rodIn: Math.min(rodIn, boreIn * 0.95), strokeIn, workingPsi, doubleActing, deadVolumeIn3: (deadMl / 1000) * IN3_PER_LITER }),
    [boreIn, rodIn, strokeIn, workingPsi, doubleActing, deadMl],
  );
  const airPerCycle = cyl.freeAirPerCycleIn3 * Math.max(1, numCylinders);
  const tanks = useMemo(
    () => tankResult({ numTanks, tankLiters: tankL, storagePsi, workingPsi, compressorLitersPerMin: compLpm, matchSeconds: matchS }, airPerCycle),
    [numTanks, tankL, storagePsi, workingPsi, compLpm, matchS, airPerCycle],
  );
  const rodBad = rodIn >= boreIn;
  const loadOk = loadLb <= 0 || cyl.extendForceLbf >= loadLb;

  return (
    <div>
      <p className="lede">
        How hard a cylinder pushes and pulls, how much air each stroke uses, and how many strokes you get from the tanks (and from a compressor). Cycle = one extend and one retract.
      </p>
      <div className="two-col">
        <div className="card">
          <div className="field-row">
            <NumField label="Bore diameter (in)" value={boreIn} onChange={setBoreIn} step={0.0625} min={0.1} />
            <NumField label="Rod diameter (in)" value={rodIn} onChange={setRodIn} step={0.0625} min={0.05} />
            <NumField label="Stroke (in)" value={strokeIn} onChange={setStrokeIn} step={0.5} min={0.1} />
          </div>
          {rodBad && <Notice tone="bad">The rod cannot be as wide as the bore.</Notice>}
          <div className="field-row">
            <NumField label="Working pressure (psi)" value={workingPsi} onChange={setWorkingPsi} step={1} min={1} max={120} hint="The regulated side that feeds the cylinders. Check the current manual for the limit." />
            <NumField label="Number of identical cylinders" value={numCylinders} onChange={setNumCylinders} step={1} min={1} max={20} />
            <NumField label="Air in tubing per stroke (mL)" value={deadMl} onChange={setDeadMl} step={1} min={0} hint="Tubing and fittings between the valve and the cylinder." />
          </div>
          <div className="field">
            <label>
              <input type="checkbox" checked={doubleActing} onChange={(e) => setDoubleActing(e.target.checked)} style={{ width: "auto", marginRight: 6 }} />
              Double acting (air pushes both ways). Untick for spring-return.
            </label>
          </div>
          <NumField label="Load you need to push (lbf), optional" value={loadLb} onChange={setLoadLb} step={5} min={0} />
          <h3>Tanks and compressor</h3>
          <div className="field-row">
            <NumField label="Number of tanks" value={numTanks} onChange={setNumTanks} step={1} min={0} max={20} />
            <NumField label="Volume of one tank (L)" value={tankL} onChange={setTankL} step={0.01} min={0.01} hint="Read it off your tank's label." />
            <NumField label="Starting storage pressure (psi)" value={storagePsi} onChange={setStoragePsi} step={1} min={0} max={200} hint="Check the manual for the allowed storage pressure." />
          </div>
          <div className="field-row">
            <NumField label="Compressor flow (L/min of free air)" value={compLpm} onChange={setCompLpm} step={1} min={0} hint="From the compressor data sheet. CFM × 28.3 = L/min. 0 means no compressor." />
            <NumField label="Time to use air (s)" value={matchS} onChange={setMatchS} step={5} min={1} hint="A match is usually 150 s." />
          </div>
        </div>

        <div className="card">
          <h3>Force</h3>
          <div className="calc-stats">
            <Stat label="Extend force" value={`${cyl.extendForceLbf.toFixed(1)} lbf`} tone="accent" sub={`${cyl.extendAreaIn2.toFixed(2)} in² × ${workingPsi} psi`} />
            <Stat label="Retract force" value={doubleActing ? `${cyl.retractForceLbf.toFixed(1)} lbf` : "spring"} sub={doubleActing ? `${cyl.retractAreaIn2.toFixed(2)} in² (rod takes room)` : "not calculated"} />
          </div>
          {loadLb > 0 && <Notice tone={loadOk ? "good" : "bad"}>{loadOk ? `Pushes ${loadLb} lbf with ${(cyl.extendForceLbf - loadLb).toFixed(0)} lbf to spare. Real force is lower: seals and speed cost 10 to 20%.` : `Not enough: ${loadLb} lbf needs more than ${cyl.extendForceLbf.toFixed(0)} lbf. Use a bigger bore or more pressure.`}</Notice>}
          <h3>Air</h3>
          <div className="calc-stats">
            <Stat label="Free air per cycle" value={`${airPerCycle.toFixed(1)} in³`} sub={`${(airPerCycle / IN3_PER_LITER * 1000).toFixed(0)} mL at atmosphere, all cylinders`} />
            <Stat label="Usable air in tanks" value={`${(tanks.usableFreeAirIn3 / IN3_PER_LITER).toFixed(1)} L`} sub="above working pressure" />
            <Stat label="Cycles, tanks only" value={`${tanks.actuationsNoCompressor}`} tone="accent" />
            <Stat label="Cycles, with compressor" value={`${tanks.actuationsWithCompressor}`} tone="accent" sub={compLpm > 0 ? `over ${matchS} s` : "set a compressor flow to see it"} />
            {compLpm > 0 && <Stat label="Compressor alone keeps up with" value={`${tanks.sustainedCyclesPerMin.toFixed(1)} cycles/min`} />}
          </div>
          {tanks.actuationsNoCompressor < 10 && <Notice tone="warn">Under 10 cycles from the tanks alone. Use fewer or smaller cylinders, shorter strokes, or more tanks.</Notice>}
        </div>
      </div>
      <Assumptions>
        <li>Force = pressure × piston area. Retract side loses the area of the rod. No friction or seal loss is subtracted.</li>
        <li>Air used = (extend volume + retract volume + tubing) × (working psi + 14.7) ÷ 14.7, counted as free air at atmospheric pressure.</li>
        <li>Tanks hold air at constant temperature (isothermal). Only air above the working pressure counts as usable, because the regulator cannot supply working pressure from a tank lower than that.</li>
        <li>The compressor adds flow × time of free air; it is assumed to run the whole time and tank pressure never tops out.</li>
        <li>Tank size default is a typical small tank. Use your own tank's label.</li>
      </Assumptions>
    </div>
  );
}
