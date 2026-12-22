import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "../../lib/trpc";
import { useWorkspace } from "./useStrategy";
import type { StrategyApi } from "./useStrategy";
import { SaveStatus } from "../../shell/SaveStatus";
import "./strategy.css";

interface Props {
  title: string;
  lede: ReactNode;
  /** Set false for pages that don't save anything (the rules checker). */
  workspaceBar?: boolean;
  error?: Error | null;
  children: (workspace: string) => ReactNode;
  footer?: ReactNode;
}

/** Page title, one-line explanation, and the workspace picker shared by all the season-strategy pages. */
export function Frame({ title, lede, workspaceBar = true, error, children, footer }: Props) {
  const [workspace, setWorkspace] = useWorkspace();
  const trpc = useTRPC();
  const { data: workspaces = [] } = useQuery({ ...trpc.strategy.workspaces.queryOptions(), enabled: workspaceBar });
  const [newName, setNewName] = useState("");
  const all = workspaces.includes(workspace) ? workspaces : [...workspaces, workspace];

  return (
    <div className="st-page">
      <SaveStatus />
      <h1>{title}</h1>
      <p className="lede">{lede}</p>
      {workspaceBar && (
        <div className="card st-ws">
          <div className="field">
            <label htmlFor="st-ws">Workspace</label>
            <select id="st-ws" value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
              {all.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="st-ws-new">New workspace (for example a practice run)</label>
            <div className="st-inline">
              <input id="st-ws-new" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} placeholder="Practice – REEFSCAPE" />
              <button
                disabled={!newName.trim()}
                onClick={() => {
                  setWorkspace(newName.trim());
                  setNewName("");
                }}
              >
                Open
              </button>
            </div>
          </div>
        </div>
      )}
      {error && <p className="error">Something went wrong: {error.message}</p>}
      {children(workspace)}
      {footer && <p className="source-note">{footer}</p>}
    </div>
  );
}

/** Shows the last save/load failure so an edit that did not stick is never silent. */
export function ApiError({ api }: { api: StrategyApi }) {
  return api.error ? <p className="error">That did not save: {api.error.message}</p> : null;
}
