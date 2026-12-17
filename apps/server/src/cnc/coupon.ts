import { buildCoupons, couponJson, type Coupon, type CouponFeature } from "@frckickoff/shared";

/** The shape the page and the PDF need: a G-code file, and one row per bore so they can say what was cut where. */
export interface CouponBore {
  /** number printed on the sheet: the coupon marks each bore with that many spot dots */
  label: number;
  kind: "bolt hole" | "bearing bore" | "hex bore" | "MAXSpline bore";
  /** the drawn size, inches (diameter, or across flats for hex) */
  nominal: number;
  /** the offset the program cuts this bore at, inches added to the drawn size */
  offset: number;
  x: number;
  y: number;
}

export interface TestCoupon {
  id: string;
  title: string;
  material: string;
  thickness: number;
  filename: string;
  gcode: string;
  /** coupon size, inches */
  size: { x: number; y: number };
  bores: CouponBore[];
  /** the part's real outline and every cut-out as closed loops in the coupon frame (inches from its front-left corner): circles, hexes and the slot as they are cut */
  outline: [number, number][][];
  notes: string[];
}

const KIND_LABEL: Record<Exclude<CouponFeature["kind"], "slot">, CouponBore["kind"]> = {
  hole: "bolt hole",
  bearing: "bearing bore",
  hex: "hex bore",
};

function fraction(t: number): string {
  const known: Record<number, string> = { 0.125: "1/8", 0.25: "1/4" };
  return known[t] ?? String(t);
}

function toTestCoupon(c: Coupon): TestCoupon {
  const program = c.plan.result.programs[0];
  if (!program) throw new Error(`coupon ${c.name} has no program`);
  const info = couponJson(c) as { instructions: string };
  const kinds = new Set(c.features.map((f) => f.kind));
  const what = kinds.has("bearing") ? "bearing bores" : "bolt holes and hex bores";
  const bores: CouponBore[] = [];
  const notes: string[] = [info.instructions];
  for (const f of c.features) {
    if (f.kind === "slot") {
      notes.push(`Also on this coupon: a ${f.nominal} in wide slot (no offset), to check slot fit.`);
      continue;
    }
    bores.push({ label: f.column, kind: KIND_LABEL[f.kind], nominal: f.nominal, offset: f.offset, x: f.center[0], y: f.center[1] });
  }
  const partOffset = c.plan.result.stock.partOffset;
  const loops = c.plan.result.preview[0]?.partOutline ?? [];
  const outline = loops.map((loop) => loop.map((p): [number, number] => [p[0] - partOffset[0], p[1] - partOffset[1]]));
  return {
    id: c.name,
    title: `Fit test coupon, ${fraction(c.thickness)} in 6061 (${what})`,
    material: "6061 aluminum plate",
    thickness: c.thickness,
    filename: program.filename,
    gcode: program.gcode,
    size: c.size,
    bores,
    outline,
    notes,
  };
}

let memo: TestCoupon[] | null = null;

/** Build every coupon (slow: it runs the real CAM). Called in a worker thread at boot; see cam-runner.ts. */
export function buildTestCoupons(): TestCoupon[] {
  return [...buildCoupons(0.25), ...buildCoupons(0.125)].map(toTestCoupon);
}

export function setCouponMemo(coupons: TestCoupon[]): void {
  memo = coupons;
}

/** The CAM takes a while, and the coupons never change: built once per process (normally warmed at boot). */
export function testCoupons(): TestCoupon[] {
  memo ??= buildTestCoupons();
  return memo;
}
