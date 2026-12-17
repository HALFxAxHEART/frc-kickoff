import type { BuildRequest, LightenSource, PlateLayout, PlateLightenParams, PlateLightenResult, TubeResult, TubeSpec } from "@frckickoff/shared";

/** Messages between the server and the generator worker thread (plain data only: it is structured-cloned). */
export type GenRequest =
  | { kind: "lighten"; source: LightenSource; params: PlateLightenParams; layout: PlateLayout }
  | { kind: "tube"; spec: TubeSpec };

export type GenOutput =
  | { kind: "lighten"; result: PlateLightenResult; build: BuildRequest | null }
  | { kind: "tube"; result: TubeResult; build: BuildRequest | null };

/** `user: true` = the pattern itself is the problem and `error` is in words a student can read. */
export type GenReply = { ok: true; output: GenOutput } | { ok: false; user: boolean; error: string };
