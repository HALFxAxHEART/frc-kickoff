import { setupParamsSchema, type SetupParams, type SetupTool } from "@frckickoff/shared";

/** Unsaved work for tools whose inputs do not fit in the address bar, kept in this browser. One per saved setup, plus one "new". */
const key = (tool: SetupTool, id: string | null) => `frckickoff.draft.${tool}.${id ?? "new"}`;

export function loadDraft(tool: SetupTool, id: string | null): SetupParams | null {
  try {
    const text = localStorage.getItem(key(tool, id));
    if (!text) return null;
    const parsed = setupParamsSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    console.warn("Could not read the working copy:", error);
    return null;
  }
}

export function saveDraft(tool: SetupTool, id: string | null, values: SetupParams): void {
  try {
    localStorage.setItem(key(tool, id), JSON.stringify(values));
  } catch (error) {
    console.warn("Could not keep the working copy in this browser:", error);
  }
}

export function clearDraft(tool: SetupTool, id: string | null): void {
  try {
    localStorage.removeItem(key(tool, id));
  } catch (error) {
    console.warn("Could not clear the working copy:", error);
  }
}
