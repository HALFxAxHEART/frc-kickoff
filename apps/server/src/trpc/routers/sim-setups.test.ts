import { beforeEach, describe, expect, test } from "bun:test";
import { db, schema } from "@frckickoff/db";
import { appRouter } from "../router";

const api = () => appRouter.createCaller({ resHeaders: new Headers(), ip: "203.0.113.9" }).simSetups;
const codeOf = (p: Promise<unknown>) => p.then(() => "allowed", (e: { code?: string }) => e.code ?? "error");

beforeEach(async () => {
  await db.delete(schema.simSetups);
});

describe("saved Intake Lab setups", () => {
  for (const tool of ["slapdownlab", "straightlab"] as const) {
    test(`${tool}: anyone can save, list, read, copy and delete`, async () => {
      const data = { tool, params: { lab: { driveFtPerSec: 5 } } };
      const row = (await api().create({ name: "layout", data }))!;
      expect((await api().list({ tool })).map((r) => r.id)).toEqual([row.id]);
      expect((await api().get({ id: row.id })).data).toEqual(data);
      const copy = (await api().duplicate({ id: row.id }))!;
      expect((await api().list({})).map((r) => r.id).sort()).toEqual([row.id, copy.id].sort());
      await api().delete({ id: row.id });
      expect((await api().list({ tool })).map((r) => r.id)).toEqual([copy.id]);
    });
  }
});

describe("rows kept under removed tool ids", () => {
  const oldRow = async (tool: string) => {
    const [row] = await db
      .insert(schema.simSetups)
      // an id the column type no longer allows is the point of this test
      .values({ tool: tool as "arm", name: "old hidden layout", data: { tool: "arm", params: {} } })
      .returning();
    return row!;
  };

  test("never listed, read, changed, copied or deleted, and the list still works", async () => {
    const old = [await oldRow("previewintake"), await oldRow("previewstraight")];
    const open = (await api().create({ name: "open", data: { tool: "arm", params: {} } }))!;
    expect((await api().list({})).map((r) => r.id)).toEqual([open.id]);
    for (const row of old) {
      expect(await codeOf(api().get({ id: row.id }))).toBe("NOT_FOUND");
      expect(await codeOf(api().update({ id: row.id, name: "changed" }))).toBe("NOT_FOUND");
      expect(await codeOf(api().duplicate({ id: row.id }))).toBe("NOT_FOUND");
      await api().delete({ id: row.id });
    }
    const all = await db.select().from(schema.simSetups);
    expect(all.filter((r) => r.name === "old hidden layout").length).toBe(2);
  });

  test("the old ids cannot be saved to any more", async () => {
    const data = { tool: "previewintake", params: {} };
    // the input check is what is being tested, so the wrong type is on purpose
    expect(await codeOf(api().create({ name: "x", data: data as unknown as { tool: "arm"; params: Record<string, never> } }))).toBe("BAD_REQUEST");
  });
});
