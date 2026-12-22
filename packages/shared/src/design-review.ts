/**
 * Design review checklist. Source: "5090 CAD Standards 2027 v1" (/workspace/frc-2027/cad-standards/cad-standards.html).
 * Section 7 of that page ("Before every design review") is the first group; the rest are the rules from sections 1-6
 * that a reviewer can answer yes or no to. Ids are stable: ticks are saved by id.
 */
export interface ReviewItem {
  id: string;
  text: string;
}
export interface ReviewGroup {
  id: string;
  title: string;
  /** Section of the CAD standards page this came from. */
  section: string;
  items: ReviewItem[];
}

export const DESIGN_REVIEW_SOURCE = "5090 CAD Standards 2027 v1 (cad-standards.html)";

export const DESIGN_REVIEW_GROUPS: ReviewGroup[] = [
  {
    id: "before",
    title: "Before the review",
    section: "7",
    items: [
      { id: "fits", text: "Fits the frame perimeter and extension limits in this year's manual" },
      { id: "weight", text: "Weight from Onshape mass properties (materials set) is within budget" },
      { id: "reach", text: "Every bolt is reachable with a tool; battery, SystemCore and breakers reachable in the pit" },
      { id: "bumpers", text: "Bumpers modeled; nothing pokes past them" },
      { id: "named", text: "Parts named, Version created, DXF/STL exports ready" },
      { id: "buildable", text: "We can build it with our machines in the hours on the Gantt chart" },
    ],
  },
  {
    id: "onshape",
    title: "Onshape setup",
    section: "1",
    items: [
      { id: "units", text: "Units are inches, 3 decimals; origin is robot center on the floor, +X = robot front" },
      { id: "layout", text: "Subsystem starts from the master layout sketch (frame perimeter, bumpers, game-piece path, extension limits)" },
      { id: "partnames", text: "Part names follow the 27-XXX-000 pattern and material is set on every part" },
      { id: "cots", text: "COTS parts come from MKCad / vendor libraries, none redrawn" },
    ],
  },
  {
    id: "hardware",
    title: "Hardware and holes",
    section: "2",
    items: [
      { id: "freefit", text: "Free-fit holes everywhere; alignment features (dowel, slot, tab) where precision matters" },
      { id: "fasteners", text: "No 10-24 screws and no 8-32 button heads; threaded fasteners into metal have a nylock or blue Loctite (never Loctite into polycarb)" },
    ],
  },
  {
    id: "stock",
    title: "Stock material",
    section: "3",
    items: [
      { id: "thickness", text: "Thickness is 1/16 (no load), 1/8 (default) or 1/4 (high load, pocketed); anything else was agreed with a mentor" },
      { id: "tube", text: "Tube is 2x1 or 1x1 6061 with holes on the 1/2 in grid" },
      { id: "polycarb", text: "Polycarb used only for guards, hoods and hoppers, never as structure" },
      { id: "shafts", text: "Shafts are 1/2 in rounded hex or MAXSpline; dead axles on pivots" },
      { id: "offstandard", text: "Any off-standard stock was ordered on day 1 or the mentor was told" },
    ],
  },
  {
    id: "pocketing",
    title: "Pocketing",
    section: "4",
    items: [
      { id: "thinner", text: "Checked whether the part can be thinner stock before pocketing" },
      { id: "pocketrules", text: "Ribs at least 0.14 in; outer border at least 0.125 in; bearing bore ring at least 0.20 in; bolt boss at least 0.30 in; inside fillets at least 0.10 in" },
      { id: "nopocket", text: "Bumper mounts, frame rails, parts that get hit, polycarb and parts under 0.1 lb are not pocketed" },
      { id: "pocketlast", text: "Pocketing happens after this review, once geometry is frozen" },
    ],
  },
  {
    id: "transmission",
    title: "Power transmission",
    section: "5",
    items: [
      { id: "belts", text: "Belts are HTD 5 mm, sized with the belt calculator plus 0.010 in on center distance; tensioner on long or position-critical runs" },
      { id: "gears", text: "Gear center distance checked: (N1 + N2) / 40 + 0.003 in for 20 DP" },
      { id: "gearbox", text: "MAXPlanetary gearbox, 2 stages or fewer; critical pivots use a belt stage after it" },
      { id: "retain", text: "Shafts retained with a 10-32 bolt and washer, spacers between parts, no shaft collars" },
    ],
  },
  {
    id: "controllable",
    title: "Controllable by software",
    section: "6",
    items: [
      { id: "dof", text: "2 stacked degrees of freedom or fewer (3 only if very confident)" },
      { id: "direct", text: "Sprocket or pulley bolted straight to the arm in position-controlled joints" },
      { id: "hardstop", text: "Every position mechanism has a hard stop for zeroing and room for an absolute encoder on the pivot" },
      { id: "wires", text: "Room for wires away from moving parts, sensors (beam break / CANrange) and the camera's line of sight" },
    ],
  },
];

export const DESIGN_REVIEW_ITEM_IDS: string[] = DESIGN_REVIEW_GROUPS.flatMap((g) => g.items.map((i) => i.id));
