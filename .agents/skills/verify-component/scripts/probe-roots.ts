import { runBrowser } from "./browser.ts";
import { required } from "./common.ts";
import type { connectMcp, Session } from "./mcp.ts";
import type { Check } from "./probe-page.ts";

interface PageRoots {
  roots: string[];
  revision: number;
}

async function pageRoots(): Promise<PageRoots> {
  return JSON.parse(required(await runBrowser(["inspect-roots"]), "the live page root set"));
}

export async function reconcileRoots(
  client: Awaited<ReturnType<typeof connectMcp>>,
  recorded: string[],
) {
  const before = await pageRoots();
  const sessions = await client.call<Session[]>("list_sessions");
  const after = await pageRoots();
  const expected = [...new Set([...recorded, ...before.roots, ...after.roots])];

  const connected = sessions.filter(
    ({ session, connected }) => connected && after.roots.includes(session),
  );

  const missing = expected.filter((id) => !connected.some(({ session }) => session === id));

  return { ...after, connected, missing, changed: before.revision !== after.revision, recorded };
}

export function rootCheck(
  roots: Awaited<ReturnType<typeof reconcileRoots>>,
  evidence: string,
): Check {
  const healthy = roots.connected.length > 0 && !roots.missing.length && !roots.changed;

  return {
    rule: "session-connected",
    status: healthy ? "PASS" : "FAIL",
    expected: "all recorded and live page roots connected through DevTools",
    found: `${roots.connected.length} connected root(s)${roots.missing.length ? "; missing or disconnected: " + roots.missing.join(", ") : ""}${roots.changed ? "; root set changed during reconciliation" : ""}`,
    evidence,
  };
}
