/**
 * Test setup (bun test, preload): an in-process Postgres (PGlite behind a socket) with the real
 * migrations applied, DATABASE_URL pointing at it, and the CNC folders in a temp dir. It runs before any
 * test file imports @frckickoff/db, which reads DATABASE_URL at import time.
 */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const root = mkdtempSync(join(tmpdir(), "cnc-test-"));
process.env.CNC_DATA_DIR = join(root, "data");
process.env.GEOMETRY_QUEUE_DIR = join(root, "queue");
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "error";
// The mentor PIN in tests is "mentor-pin-1"; the self-test token is below.
process.env.CNC_SETTINGS_PIN_HASH = await Bun.password.hash("mentor-pin-1", { algorithm: "argon2id", memoryCost: 1024, timeCost: 1 });
process.env.CNC_SELFTEST_TOKEN = "test-selftest-token-0123";

const pg = await PGlite.create();
const migrations = new URL("../../../../packages/db/migrations/", import.meta.url).pathname;
for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(migrations, file), "utf8").split("--> statement-breakpoint")) {
    if (stmt.trim()) await pg.exec(stmt);
  }
}
const port = 55000 + Math.floor(Math.random() * 4000);
const server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1" });
await server.start();
process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
