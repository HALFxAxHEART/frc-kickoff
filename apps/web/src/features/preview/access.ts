/**
 * The mentor preview lock, browser side. The code is kept in this browser and sent in a header (never in the
 * address). Nothing about the ball is in this bundle: the server sends it once the code checks out.
 */
import { useSyncExternalStore } from "react";
import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client";
import type { AppRouter } from "@frckickoff/server";
import type { EllipsoidBall } from "@frckickoff/shared";
import type { NavGroup } from "../../nav";

const KEY = "frc5090.previewCode";

export type PreviewPiece = EllipsoidBall & { name: string };

export interface PreviewState {
  status: "checking" | "locked" | "unlocked";
  piece: PreviewPiece | null;
  /** why it is locked, when there is something to say */
  error: string;
}

/** Only shown in the menu once unlocked. */
export const PREVIEW_NAV_GROUP: NavGroup = {
  key: "preview",
  label: "Preview",
  items: [
    { to: "/preview/intake", label: "Intake preview", emoji: "🔒", desc: "Mentor preview." },
    { to: "/preview/straightener", label: "Straightener preview", emoji: "🔒", desc: "Mentor preview." },
  ],
};

/** An HTTP header can only carry plain characters; anything else is treated as no code. */
const headerSafe = (code: string): boolean => /^[\x21-\x7e][\x20-\x7e]{0,198}$/.test(code);

function storedCode(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    const code = localStorage.getItem(KEY) ?? "";
    return headerSafe(code) ? code : "";
  } catch (error) {
    console.warn("Preview: this browser blocks storage", error);
    return "";
  }
}

let memoryCode = "";
const currentCode = (): string => storedCode() || memoryCode;

function keepCode(code: string): void {
  memoryCode = code;
  try {
    if (code) localStorage.setItem(KEY, code);
    else localStorage.removeItem(KEY);
  } catch (error) {
    // Private browsing can block storage: the code then only lasts until the page is closed.
    console.warn("Preview: could not remember the code", error);
  }
}

/** Added to every API call, so saved preview setups show up for someone who is unlocked. */
export function previewHeaders(): Record<string, string> {
  const code = currentCode();
  return code ? { "x-preview-code": code } : {};
}

let state: PreviewState = { status: currentCode() ? "checking" : "locked", piece: null, error: "" };
const listeners = new Set<() => void>();
const lockListeners = new Set<() => void>();

function set(next: PreviewState): void {
  state = next;
  listeners.forEach((l) => l());
}

/** Run when the preview is locked again, to drop anything fetched while unlocked. */
export function onPreviewLock(fn: () => void): void {
  lockListeners.add(fn);
}

async function ask(code: string): Promise<PreviewPiece> {
  const client = createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: "/api/trpc", headers: () => ({ "x-preview-code": code }) })] });
  return client.preview.access.query();
}

const isRefusal = (error: unknown): boolean =>
  error instanceof TRPCClientError && ["UNAUTHORIZED", "FORBIDDEN"].includes((error.data as { code?: string } | undefined)?.code ?? "");

const message = (error: unknown): string => (error instanceof Error ? error.message : "The code could not be checked.");

async function verifyStored(): Promise<void> {
  const code = currentCode();
  if (!code) {
    set({ status: "locked", piece: null, error: "" });
    return;
  }
  try {
    const piece = await ask(code);
    if (currentCode() === code) set({ status: "unlocked", piece, error: "" });
  } catch (error) {
    console.warn("Preview: stored code not accepted", error);
    // a refused code is forgotten; a network or server problem keeps it for next time
    if (isRefusal(error)) keepCode("");
    set({ status: "locked", piece: null, error: message(error) });
  }
}

/** Tries a typed code. Returns "" when it worked, else what to tell the person. */
export async function unlockPreview(code: string): Promise<string> {
  const trimmed = code.trim();
  if (!headerSafe(trimmed)) return "That code is not right.";
  try {
    const piece = await ask(trimmed);
    keepCode(trimmed);
    set({ status: "unlocked", piece, error: "" });
    return "";
  } catch (error) {
    console.warn("Preview: code not accepted", error);
    return message(error);
  }
}

export function lockPreview(): void {
  keepCode("");
  set({ status: "locked", piece: null, error: "" });
  lockListeners.forEach((l) => l());
}

let started = false;
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    void verifyStored();
    // locked or unlocked in another tab
    window.addEventListener("storage", (e) => {
      if (e.key !== KEY) return;
      if (e.newValue === null) lockPreview();
      else void verifyStored();
    });
  }
  return () => listeners.delete(listener);
}

export function usePreviewAccess(): PreviewState {
  return useSyncExternalStore(subscribe, () => state);
}
