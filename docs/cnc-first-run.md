# Onefinity CNC: first run with the /cnc G-code

This is the checklist for the first day the kickoff site's G-code goes on the real machine
(Onefinity Foreman 48x48, Redline controller, 80 mm spindle, one bit: SpeTool 1/8" single-flute
O-flute upcut). Do it in order. Nothing the site makes has been cut on our machine yet, so every
number in it is a **starting value**. This first day is where we prove them.

Bring: scrap 6061 at 1/8" (about 6 x 8 in) and, if you have it, 1/4", calipers, a 1/2" rounded-hex
shaft, a 1.125" flanged bearing (FR8), 10-32 and 1/4-20 bolts, eye and ear protection.

## 0. Before you start (once)
1. **Spindle mode.** Redline Settings > Spindle must be **Redline VFD (RS-485)**. Then `M3 S18000`
   sets the speed and the controller waits until the spindle reaches it before moving.
   (The On/Off mode shares output 0 with M7 and would not wait.)
2. **Vac and air.** The programs turn the vacuum on with `M7` (output 0) and the air blast with
   `M8` (output 1), and turn both off with `M9` at the end. Until the relays are wired, switch them by hand.
3. **Warm up a cold spindle** with the controller's warm-up routine (Spindle page).
4. **Home the machine** before every program. The controller refuses programs that leave the travel limits.

## 1. Load the files
- On kickoff.stapulasolutions.com/cnc open **"First time on the machine?"**. Download the
  **1/8" fit coupon** (`coupon-125-fits.ngc`, about 45 min) and its PDF. The **1/8" bearing coupon**
  (`coupon-125-bearing.ngc`, about 50 min) is the second run. The 1/4" versions are for later.
- Files are `.ngc` (the extension RealTime CNC's own post-processors use). Copy them to the controller.

## 2. Hold the sheet and zero
1. Lay the scrap on the sacrificial MDF top. Clamp it **on the edges only**, with at most 1/8" of bite.
   The program never cuts the outer **0.375" strip** of the sheet. That strip is the clamp zone, and
   the PDF shows it hatched. Grab a sheet at least the "min stock" size printed on the PDF.
2. Put the bit in the **1/4" ER20 collet** (it has a 1/4" shank, even though it cuts 1/8").
   Use the shortest stick-out that clears the clamps.
3. Zero with the touch probe on the **front-left corner** of the sheet. Pick the front-left corner
   in the probe routine; it sets X0 Y0 at the corner and Z0 on the **top of the sheet** (G54).

## 3. Air cut (always, the first time)
Set Z0 about **0.5" above** the top of the sheet (probe, then jog up 0.5 and zero Z again), spindle
on, and run the whole program in the air. Watch that it:
- starts by going up to the machine top (`G53 G0 Z0`) and stays inside the sheet,
- never moves into the clamp strip,
- ramps or spirals down for every feature (it never plunges straight down),
- cuts holes and pockets **first** and the outside outline **last**.
- For a tube: air-cut one program with a clamp next to a hole pattern and watch the boot clearance.
Then re-probe Z on the sheet top for the real cut.

## 4. Cut the fit coupon (scrap)
- Stay at the machine the whole time. Air blast on the bit. If the sound turns to a squeal or
  chatter, or chips weld to the bit, **pause**, clear the chips and drop the feed (see step 6).
- The outline is held by **tabs** (0.030" in aluminum). When it's done, cut or snap the tabs and file
  them flush. Deburr everything.

## 5. Measure and enter the fits
The coupon has five columns numbered by **spot dots** (1 dot = column 1 ... 5 dots = column 5).
Each column cuts the bore slightly different from the drawn size:

| column | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| offset (in, added to the drawn size) | -0.004 | -0.002 | 0 | +0.002 | +0.004 |

Rows on the fit coupon: 0.177 (8-32 clearance), 0.201 (10-32 clearance), 0.266 (1/4-20 clearance),
1/2" hex bore, and a 0.25" slot (to check the slot width). The bearing coupon has five 1.125" bores
with the same offsets.

For each kind, find the column that fits the way we want:
- **bolt holes**: the bolt slides through freely, no slop you can feel;
- **1/2" hex**: the rounded-hex shaft slides in by hand with no rattle (the bit leaves R0.0625
  corners, and the coupon shows whether that clears a rounded hex);
- **bearing bore (1.125)**: the FR8 bearing presses in by hand or with a light tap and doesn't fall out.

Open **Settings** on /cnc and enter that column's offset under **Router fits** (bolt holes,
bearing bores, hex bores). Every program made after that uses it. Write the numbers into the
"Router fits" line of the CAD Standards too.

MAXSpline bores aren't on the coupon (REV doesn't publish a bore drawing we could cut from). Test
one on a real part before trusting it.

## 6. Speeds (only after a clean scrap cut)
The site's speeds are slow on purpose:

| material | rpm | feed (ipm) | ramp (ipm) | depth per pass (in) |
|---|---|---|---|---|
| 6061 plate | 18000 | 24 | 12 | 0.020 |
| 6061 tube wall | 18000 | 20 | 10 | 0.0125 |
| polycarbonate | 18000 | 55 | 20 | 0.0625 |
| HDPE / UHMW, Delrin, plywood / MDF | 18000 | 60 | 20 | 0.0625 |

Sources: the Amana single O-flute aluminum and plastic charts, SpeTool's aluminum Q&A (20-30 ipm,
about 0.010" per pass for a 1/8" bit), and Onefinity forum reports of 6061 cut at 20 ipm and 0.020"
(and of four 1/8" bits snapped at 100 ipm). Per-material plastic and wood values are our own
judgement, not published numbers.

If the scrap cut was clean (good chips, no squeal, bit cool), raise the speed in
**Settings > Speeds** a step at a time (for example feed 125%, then 150%). The site caps aluminum at
40 ipm and 0.030" per pass whatever you type. New programs use the new speed; the PDF prints it.

## 7. First real plate
1. Upload the part's STEP on /cnc, pick the material, and read the verdict. **CAN'T MACHINE** means
   don't cut it: the page says why and what to change. **WARNINGS** means read every note first.
2. Print the spec sheet. It has the sheet size, the setup and the safety checklist.
3. Same routine: clamp outside the strip, probe the front-left corner and the top, air cut, then cut.
4. Tubes (6061 box tube on the tube board jig): there's **one program per face**.
   - Zero is different from plates: **X0 = the stop face, Y0 = the fence edge, Z0 = the TOP OF THE TUBE
     BOARD** (not the tube). Probe Z on the board right next to the tube. The programs know how tall the
     tube is as it lies. If you zeroed Z on top of the tube by habit, the bit stays 1-2" up in
     the air and cuts nothing: stop and re-zero on the board. (That is why the board is the zero: the
     common mistake is harmless.)
   - Because Z0 is on the board, you only zero once per tube. Run the first program, flip the tube to the
     next face the PDF names, push it against the stop and the fence again, clamp, and run the next one.
   - Clamps press the tube's SIDES and the whole top face is cut. Before the first run, check that the spindle
     clears every clamp (boot 5.5 in wide, clamp body and bolts). If anything stands above the tube, move the
     clamp or stop. If a clamp would land on a cut-out part of the wall, move it to solid tube.
   - Keep holes out of the first 0.5" and the last 1" of the tube (the jig stop and the board edge).

## If something goes wrong
- **Bit breaks / squeals**: feed too high or chips packing. Clear chips, air blast on, lower the
  speed in Settings, re-run from the start of that feature.
- **Holes too tight / loose**: redo step 5 with the coupon and adjust the fit offset.
- **"Out of bounds" on start**: re-home; check the sheet zero is the front-left corner.
- **The site says the analyzer is down**: see `docs/cnc-ops.md`.
