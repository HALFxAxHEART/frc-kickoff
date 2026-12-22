import { useEffect, useState } from "react";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import type { AppRouter } from "@frckickoff/server";

/**
 * Photo upload and delete can need a team code (the server's TEAM_EDIT_CODE). The code is typed once, kept in
 * this browser's localStorage, and sent in a header (never in the address).
 */
const KEY = "frc5090.teamCode";

export function getTeamCode(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function saveTeamCode(code: string): void {
  try {
    if (code) localStorage.setItem(KEY, code);
    else localStorage.removeItem(KEY);
  } catch {
    // Private browsing can block storage: the code then only lasts until the page is closed.
  }
}

/** A second tRPC client that adds the team code header, for the calls that need it. */
export const codedClient = createTRPCClient<AppRouter>({
  links: [httpBatchLink({ url: "/api/trpc", headers: () => ({ "x-team-code": getTeamCode() }) })],
});

export interface TeamCode {
  /** true when the server wants a code. null while we are still asking. */
  required: boolean | null;
  /** a code is saved on this device (it may still turn out to be wrong) */
  has: boolean;
  /** Tests the code with the server; saves it only if it is right. Returns an error text or "". */
  submit: (code: string) => Promise<string>;
  forget: () => void;
}

export function useTeamCode(): TeamCode {
  const [required, setRequired] = useState<boolean | null>(null);
  const [has, setHas] = useState(getTeamCode() !== "");

  useEffect(() => {
    let live = true;
    fetch("/api/strategy/auth")
      .then((r) => r.json() as Promise<{ required: boolean }>)
      .then((b) => live && setRequired(b.required))
      .catch(() => live && setRequired(false));
    return () => {
      live = false;
    };
  }, []);

  return {
    required,
    has,
    forget: () => {
      saveTeamCode("");
      setHas(false);
    },
    submit: async (code) => {
      const res = await fetch("/api/strategy/auth", { method: "POST", headers: { "x-team-code": code } });
      const body: { error?: string } = await res.json().catch(() => ({}));
      if (!res.ok) return body.error ?? `The code could not be checked (${res.status}).`;
      saveTeamCode(code);
      setHas(true);
      return "";
    },
  };
}

export function CodeGate({ team }: { team: TeamCode }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  if (team.required !== true) return null;
  if (team.has) {
    return (
      <p className="muted st-small">
        Team code saved on this device. <button onClick={team.forget}>Forget it</button>
      </p>
    );
  }
  return (
    <div className="card">
      <label htmlFor="team-code">Team code (needed to add or remove photos)</label>
      <div className="st-inline">
        <input id="team-code" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
        <button
          className="primary"
          disabled={!code}
          onClick={() => {
            void team.submit(code).then((msg) => {
              setError(msg);
              if (!msg) setCode("");
            });
          }}
        >
          Use code
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
