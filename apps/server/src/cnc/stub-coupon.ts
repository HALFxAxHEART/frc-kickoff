/**
 * STUB test coupon. The real one is `testCoupon.ts` from the cnc-cam branch. The shape below is what the
 * server needs: a G-code file, and one row per bore so the page and the PDF can say what was cut where.
 */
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
  notes: string[];
}

export function testCoupons(): TestCoupon[] {
  const offsets = [-0.004, -0.002, 0, 0.002, 0.004];
  const rows: { kind: CouponBore["kind"]; nominal: number }[] = [
    { kind: "bolt hole", nominal: 0.201 },
    { kind: "bearing bore", nominal: 1.125 },
    { kind: "hex bore", nominal: 0.5 },
  ];
  const bores: CouponBore[] = [];
  rows.forEach((row, r) =>
    offsets.forEach((offset, c) => bores.push({ label: c + 1, kind: row.kind, nominal: row.nominal, offset, x: 0.75 + c * 1.1, y: 0.7 + r * 1.2 })),
  );
  return [
    {
      id: "coupon-quarter-6061",
      title: "Fit test coupon, 1/4 in 6061 (PLACEHOLDER until the real one is swapped in)",
      material: "6061 aluminum plate",
      thickness: 0.25,
      filename: "test-coupon-quarter-6061.ngc",
      gcode: "%\n(PLACEHOLDER TEST COUPON - NOT FOR THE MACHINE)\nM30\n%\n",
      size: { x: 6.25, y: 4.5 },
      bores,
      notes: ["Placeholder data: replace with testCoupon.ts from the cnc-cam branch."],
    },
  ];
}
