/**
 * DEV ONLY: an in-memory Postgres (PGlite behind a socket) with the real migrations applied, for running the
 * whole /cnc stack locally without Docker.   bun src/cnc/dev-stack-db.ts [port]   (default 55433)
 * Then: DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55433/postgres bun src/index.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const port = Number(process.argv[2] ?? 55433);
const pg = await PGlite.create();
const migrations = new URL("../../../../packages/db/migrations/", import.meta.url).pathname;
for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
  for (const stmt of readFileSync(join(migrations, file), "utf8").split("--> statement-breakpoint")) {
    if (stmt.trim()) await pg.exec(stmt);
  }
}
const server = new PGLiteSocketServer({ db: pg, port, host: "127.0.0.1" });
await server.start();
console.log(`pglite listening on ${port}, migrations applied`);
