export const ATMOSPHERE_PSI = 14.696;
export const IN3_PER_LITER = 61.0237;

export interface CylinderInput {
  boreIn: number;
  rodIn: number;
  strokeIn: number;
  /** Working (regulated) pressure in psi gauge. */
  workingPsi: number;
  /** Double-acting uses air both ways. Single-acting uses air to extend and a spring to retract. */
  doubleActing: boolean;
  /** Air volume in the tubing and fittings between valve and cylinder that is filled on every extend, in^3. */
  deadVolumeIn3: number;
}

export interface CylinderResult {
  extendForceLbf: number;
  /** Retract force; 0 for single-acting (spring force not modelled). */
  retractForceLbf: number;
  extendAreaIn2: number;
  retractAreaIn2: number;
  /** Air consumed by one extend plus one retract, as free air at atmospheric pressure (in^3). */
  freeAirPerCycleIn3: number;
  /** Free air for the extend stroke alone (in^3). */
  freeAirExtendIn3: number;
}

export function circleArea(diameterIn: number): number {
  return (Math.PI * diameterIn * diameterIn) / 4;
}

/** Force = pressure x area. Retract side loses the rod area. Free air = volume x absolute pressure / atmosphere. */
export function cylinderResult(c: CylinderInput): CylinderResult {
  const extendArea = circleArea(c.boreIn);
  const retractArea = Math.max(0, extendArea - circleArea(c.rodIn));
  const ratio = (c.workingPsi + ATMOSPHERE_PSI) / ATMOSPHERE_PSI;
  const extendVolume = extendArea * c.strokeIn + c.deadVolumeIn3;
  const retractVolume = c.doubleActing ? retractArea * c.strokeIn + c.deadVolumeIn3 : 0;
  return {
    extendForceLbf: c.workingPsi * extendArea,
    retractForceLbf: c.doubleActing ? c.workingPsi * retractArea : 0,
    extendAreaIn2: extendArea,
    retractAreaIn2: retractArea,
    freeAirPerCycleIn3: (extendVolume + retractVolume) * ratio,
    freeAirExtendIn3: extendVolume * ratio,
  };
}

export interface TankInput {
  numTanks: number;
  /** Volume of one storage tank in litres. */
  tankLiters: number;
  /** Starting pressure in the storage tanks, psi gauge. */
  storagePsi: number;
  workingPsi: number;
  /** Compressor output in litres per minute of free air. 0 = no compressor. */
  compressorLitersPerMin: number;
  matchSeconds: number;
}

export interface TankResult {
  storedFreeAirIn3: number;
  /** Free air that can be drawn before the tanks fall to working pressure and the regulator can no longer hold it. */
  usableFreeAirIn3: number;
  actuationsNoCompressor: number;
  /** Free air the compressor adds over the match. */
  compressorFreeAirIn3: number;
  actuationsWithCompressor: number;
  /** Cycles per minute the compressor alone could keep up with. */
  sustainedCyclesPerMin: number;
}

/**
 * Isothermal tank maths: stored air is proportional to absolute pressure x volume. Only the air above
 * working pressure is usable, because the regulator needs the tank to stay above the working pressure.
 */
export function tankResult(t: TankInput, freeAirPerCycleIn3: number): TankResult {
  const tankIn3 = t.numTanks * t.tankLiters * IN3_PER_LITER;
  const stored = (tankIn3 * (t.storagePsi + ATMOSPHERE_PSI)) / ATMOSPHERE_PSI;
  const usable = (tankIn3 * Math.max(0, t.storagePsi - t.workingPsi)) / ATMOSPHERE_PSI;
  const compressor = ((t.compressorLitersPerMin * IN3_PER_LITER) / 60) * t.matchSeconds;
  const per = Math.max(freeAirPerCycleIn3, 1e-9);
  return {
    storedFreeAirIn3: stored,
    usableFreeAirIn3: usable,
    actuationsNoCompressor: Math.floor(usable / per),
    compressorFreeAirIn3: compressor,
    actuationsWithCompressor: Math.floor((usable + compressor) / per),
    sustainedCyclesPerMin: (t.compressorLitersPerMin * IN3_PER_LITER) / per,
  };
}
