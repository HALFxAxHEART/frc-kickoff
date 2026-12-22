import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { encodeSetupParams, setupParamsSchema, type SetupTool } from "@frckickoff/shared";
import { useTRPC } from "../../../lib/trpc";
import { useSetupScope } from "./SetupScope";
import { clearDraft, loadDraft, saveDraft } from "./draft";
import "./setup.css";

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function sameParams(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

export function SetupBar({ tool }: { tool: SetupTool }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { values, replace, urlSync } = useSetupScope();
  const [searchParams, setSearchParams] = useSearchParams();
  const setupIdFromUrl = searchParams.get("setup");

  const listQuery = useQuery(trpc.simSetups.list.queryOptions({ tool }));
  const conceptsQuery = useQuery(trpc.simSetups.concepts.queryOptions());
  const saved = useMemo(() => listQuery.data ?? [], [listQuery.data]);
  const current = saved.find((s) => s.id === setupIdFromUrl) ?? null;

  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const appliedFor = useRef<string | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: trpc.simSetups.list.queryKey({ tool }) });
  const onError = (e: { message: string }) => setMessage({ kind: "error", text: e.message });

  const createMutation = useMutation(trpc.simSetups.create.mutationOptions({ onSuccess: invalidate, onError }));
  const updateMutation = useMutation(trpc.simSetups.update.mutationOptions({ onSuccess: invalidate, onError }));
  const duplicateMutation = useMutation(trpc.simSetups.duplicate.mutationOptions({ onSuccess: invalidate, onError }));
  const deleteMutation = useMutation(trpc.simSetups.delete.mutationOptions({ onSuccess: invalidate, onError }));

  function pick(id: string | null) {
    setMessage(null);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("setup", id);
        else next.delete("setup");
        return next;
      },
      { replace: true },
    );
    appliedFor.current = null;
    // back to the working copy (for tools kept in the browser, the unsaved one that was there before)
    if (!id) replace(urlSync ? {} : (loadDraft(tool, null) ?? {}));
  }

  // Tools too big for the address bar keep unsaved work in this browser. Declared before the loader below on purpose:
  // while a different setup is still loading, `appliedFor` does not match and nothing is written over it.
  useEffect(() => {
    if (urlSync) return;
    if (!setupIdFromUrl) saveDraft(tool, null, values);
    else if (current && appliedFor.current === current.id) {
      if (sameParams(current.data.params, values)) clearDraft(tool, current.id);
      else saveDraft(tool, current.id, values);
    }
  }, [tool, urlSync, values, setupIdFromUrl, current]);

  // Opening a link with ?setup=<id> (or choosing one in the list) loads its inputs, unless the link carries its own `s`.
  useEffect(() => {
    if (!current || appliedFor.current === current.id) return;
    appliedFor.current = current.id;
    setName(current.name);
    if (searchParams.get("s")) return;
    const parsed = setupParamsSchema.safeParse(current.data.params);
    const draft = urlSync ? null : loadDraft(tool, current.id);
    if (draft) replace(draft);
    else if (parsed.success) replace(parsed.data);
    else setMessage({ kind: "error", text: "This saved setup could not be read." });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const dirty = current ? !sameParams(current.data.params, values) : Object.keys(values).length > 0;

  function saveNew() {
    const trimmed = name.trim();
    if (!trimmed) {
      setMessage({ kind: "error", text: "Type a name first." });
      return;
    }
    createMutation.mutate(
      { name: trimmed, data: { tool, params: values } },
      {
        onSuccess: (row) => {
          if (row) {
            clearDraft(tool, null);
            pick(row.id);
            appliedFor.current = row.id;
            setMessage({ kind: "ok", text: `Saved "${row.name}".` });
          }
        },
      },
    );
  }

  function saveChanges() {
    if (!current) return;
    const trimmed = name.trim() || current.name;
    updateMutation.mutate({ id: current.id, name: trimmed, data: { tool, params: values } }, { onSuccess: () => setMessage({ kind: "ok", text: "Saved." }) });
  }

  function duplicate() {
    if (!current) return;
    duplicateMutation.mutate(
      { id: current.id },
      {
        onSuccess: (row) => {
          if (row) {
            pick(row.id);
            setName(row.name);
            setMessage({ kind: "ok", text: `Made a copy: "${row.name}".` });
          }
        },
      },
    );
  }

  function remove() {
    if (!current) return;
    if (!window.confirm(`Delete the saved setup "${current.name}"? This cannot be undone.`)) return;
    deleteMutation.mutate({ id: current.id }, { onSuccess: () => { pick(null); setName(""); setMessage({ kind: "ok", text: "Deleted." }); } });
  }

  async function copyLink() {
    const url = new URL(window.location.href);
    // The address bar follows the inputs after a short pause; build `s` from the inputs now so the last edit is never missing.
    if (!urlSync) {
      url.searchParams.delete("s");
      if (!current) {
        setMessage({ kind: "error", text: "Save it first: this one is too big to fit in a link on its own." });
        return;
      }
    } else if (Object.keys(values).length === 0) url.searchParams.delete("s");
    else url.searchParams.set("s", encodeSetupParams(values));
    try {
      await navigator.clipboard.writeText(url.toString());
      setMessage({ kind: "ok", text: urlSync ? "Link copied. Anyone who opens it gets these inputs." : "Link copied. It opens the last saved version." });
    } catch (error) {
      console.warn("Clipboard not available:", error);
      window.prompt("Copy this link:", url.toString());
    }
  }

  function linkConcept(conceptId: string) {
    if (!current) return;
    updateMutation.mutate({ id: current.id, conceptId: conceptId || null }, { onSuccess: () => setMessage({ kind: "ok", text: conceptId ? "Linked to the concept." : "Concept link removed." }) });
  }

  const busy = createMutation.isPending || updateMutation.isPending || duplicateMutation.isPending || deleteMutation.isPending;

  return (
    <div className="setup-bar card" aria-label="Saved setups">
      <div className="setup-bar-row">
        <div className="field">
          <label htmlFor="setup-pick">Saved setups</label>
          <select id="setup-pick" value={current?.id ?? ""} onChange={(e) => pick(e.target.value || null)}>
            <option value="">{saved.length === 0 ? "None saved yet" : "Not saved (working copy)"}</option>
            {saved.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="setup-name">Name</label>
          <input id="setup-name" type="text" maxLength={80} value={name} placeholder="e.g. Comp robot, 4in wheels" onChange={(e) => setName(e.target.value)} />
        </div>
      </div>
      <div className="setup-bar-actions">
        <button className="primary" disabled={busy} onClick={saveNew}>
          Save as new
        </button>
        {current && (
          <button disabled={busy || !dirty} onClick={saveChanges}>
            Save changes
          </button>
        )}
        {current && !urlSync && dirty && (
          <button
            onClick={() => {
              if (!window.confirm("Throw away the changes made in this browser and go back to the saved version?")) return;
              clearDraft(tool, current.id);
              const parsed = setupParamsSchema.safeParse(current.data.params);
              if (parsed.success) replace(parsed.data);
            }}
          >
            Discard changes
          </button>
        )}
        {current && (
          <button disabled={busy} onClick={duplicate}>
            Duplicate
          </button>
        )}
        <button onClick={copyLink}>Copy link</button>
        {Object.keys(values).length > 0 && (
          <button onClick={() => { clearDraft(tool, null); pick(null); setName(""); }} title="Back to the default inputs">
            Reset
          </button>
        )}
        {current && (
          <button className="danger" disabled={busy} onClick={remove}>
            Delete
          </button>
        )}
      </div>
      {current && (
        <div className="field setup-concept">
          <label htmlFor="setup-concept">Belongs to concept (optional)</label>
          <select id="setup-concept" value={current.conceptId ?? ""} onChange={(e) => linkConcept(e.target.value)}>
            <option value="">No concept</option>
            {(conceptsQuery.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="setup-status" role="status">
        {message && <span className={message.kind === "error" ? "error" : "muted"}>{message.text}</span>}
        {!message && current && dirty && <span className="muted">Unsaved changes.</span>}
        {listQuery.isError && <span className="error">Could not load saved setups: {listQuery.error.message}</span>}
      </div>
    </div>
  );
}
