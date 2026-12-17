// Parse every JSON in a directory with the Zod contract: bare reports with `reportSchema`, full
// AnalyzeResponse files (they have a `report` key) with `analyzeResponseSchema`.
//   bun run scripts/validate-reports.ts <dir> [<dir> ...]
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeResponseSchema, reportSchema } from "../src/cnc/report";

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  console.error("usage: bun run scripts/validate-reports.ts <dir> [<dir> ...]");
  process.exit(2);
}

let checked = 0;
const failures: string[] = [];
for (const dir of dirs) {
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const data: unknown = JSON.parse(readFileSync(join(dir, name), "utf8"));
    const isResponse = typeof data === "object" && data !== null && "report" in data;
    const parsed = isResponse ? analyzeResponseSchema.safeParse(data) : reportSchema.safeParse(data);
    checked += 1;
    if (parsed.success) {
      console.log(`ok    ${join(dir, name)}`);
    } else {
      failures.push(`${join(dir, name)}: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`);
      console.log(`FAIL  ${join(dir, name)}`);
    }
  }
}
console.log(`\n${checked - failures.length}/${checked} files pass the Zod schema`);
for (const f of failures) console.error(f);
process.exit(failures.length === 0 ? 0 : 1);
