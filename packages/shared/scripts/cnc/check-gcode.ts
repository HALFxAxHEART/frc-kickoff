/**
 * Re-parse emitted .ngc files and check them against their .spec.json:
 *   bun scripts/cnc/check-gcode.ts <dir-or-ngc> [...]
 * Exit code 1 if any program fails.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { checkGcode } from "../../src/cnc/verify/gcode";
import type { ProgramSpec } from "../../src/cnc/verify/spec";

function walk(p: string): string[] {
  if (statSync(p).isDirectory()) return readdirSync(p).flatMap((n) => walk(join(p, n)));
  return p.endsWith(".ngc") ? [p] : [];
}

let failed = 0;
for (const arg of process.argv.slice(2)) {
  for (const f of walk(arg)) {
    const spec = JSON.parse(readFileSync(f.replace(/\.ngc$/, ".spec.json"), "utf8")) as ProgramSpec;
    const r = checkGcode(readFileSync(f, "utf8"), spec);
    console.log(`${r.pass ? "PASS" : "FAIL"} ${f} minZ=${r.stats.minZ.toFixed(4)} tabs=${r.stats.tabsFound}`);
    for (const e of r.errors.slice(0, 20)) console.log(`   ${e}`);
    if (!r.pass) failed++;
  }
}
process.exit(failed > 0 ? 1 : 0);
