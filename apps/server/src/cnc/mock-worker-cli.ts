// bun src/cnc/mock-worker-cli.ts <queue dir>   (dev only; answers from the shared fixtures)
import { mkdir } from "node:fs/promises";
import { startMockWorker } from "./mock-worker";

const dir = process.argv[2];
if (!dir) throw new Error("usage: bun src/cnc/mock-worker-cli.ts <queue dir>");
await mkdir(dir, { recursive: true, mode: 0o777 });
startMockWorker(dir);
console.log(`mock geometry worker watching ${dir}`);
