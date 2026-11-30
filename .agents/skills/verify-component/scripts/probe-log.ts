import { setTimeout } from "node:timers/promises";
import { runBrowser } from "./browser.ts";
import { outputPath, writeJson } from "./common.ts";
import type { openCase } from "./common.ts";
import { withMcp } from "./mcp.ts";
import type { connectMcp } from "./mcp.ts";
import type { Check } from "./probe-page.ts";
import { reconcileRoots, rootCheck } from "./probe-roots.ts";

type Client = Awaited<ReturnType<typeof connectMcp>>;

type Case = NonNullable<ReturnType<typeof openCase>>;

interface Counts {
  entries: Record<string, number>;
  messages: Record<string, number>;
}

interface EntryRow {
  seq: number;
  tag: string;
  path?: string;
  label: string;
}

interface FailureFrame {
  in?: string;
  issued?: { seq: number; index: number };
  cause?: { reasons: { _tag: string }[] };
}

export interface Gesture {
  role: string;
  name: string;
  axis: string;
  distance: string;
  maxMessages: number;
}

async function rowsFor(client: Client, session: string, tag: string) {
  let after = -1;
  const entries: EntryRow[] = [];

  for (;;) {
    const { rows, total } = await client.call<{ rows: EntryRow[]; total: number }>("list_entries", {
      session,
      tag,
      after,
      limit: 500,
    });

    entries.push(...rows.filter((row) => row.tag === tag));

    if (total <= rows.length) return entries;
    const last = rows.at(-1);

    if (!last || last.seq <= after) throw new Error("DevTools entry pagination did not advance");
    after = last.seq;
  }
}

async function gestureCheckpoint(
  client: Client,
  roots: Awaited<ReturnType<typeof reconcileRoots>>,
) {
  return Promise.all(
    roots.connected.map(async (session) => ({
      session,
      counts: await client.call<Counts>("count_entries", { session: session.session }),
    })),
  );
}

export async function logHealth(port: number, browser: Case, gesture: Gesture | undefined) {
  const evidence = outputPath("log-health.json", browser.runDir);

  return withMcp(port, async (client) => {
    const data = [];
    const initial = await reconcileRoots(client, browser.sessions);
    let live = initial;
    const checks: Check[] = [rootCheck(initial, evidence)];

    let gestureEvidence;

    if (gesture && checks.every(({ status }) => status === "PASS")) {
      const before = await gestureCheckpoint(client, initial);
      await runBrowser([
        "swipe",
        "--role",
        gesture.role,
        "--name",
        gesture.name,
        "--axis",
        gesture.axis,
        "--distance=" + gesture.distance,
        "--rest",
      ]);
      await setTimeout(500);
      live = await reconcileRoots(client, [...browser.sessions, ...initial.roots]);
      const after = await gestureCheckpoint(client, live);
      const rootSetChanged = initial.revision !== live.revision;
      checks.push(rootCheck(live, evidence));

      const messages = after.reduce(
        (count, checkpoint, index) =>
          count +
          (checkpoint.counts.entries["Update"] ?? 0) -
          (before[index]?.counts.entries["Update"] ?? 0),
        0,
      );

      const complete =
        !rootSetChanged &&
        !live.missing.length &&
        before.length === after.length &&
        after.every(
          ({ session }, index) =>
            session.session === before[index]?.session.session &&
            session.first === before[index]?.session.first,
        );

      gestureEvidence = {
        ...gesture,
        waitMs: 500,
        before,
        after,
        messages,
        complete,
        rootSetChanged,
      };
      checks.push({
        rule: "messages-per-gesture",
        status: complete && messages >= 0 && messages <= gesture.maxMessages ? "PASS" : "FAIL",
        expected: `at most ${gesture.maxMessages} logged Update messages across the case roots`,
        found: complete
          ? `${messages} logged Update messages`
          : rootSetChanged
            ? `root set changed during gesture: [${initial.roots.join(", ")}] → [${live.roots.join(", ")}] (revision ${initial.revision} → ${live.revision})`
            : "session disconnected or log entries evicted during measurement",
        evidence,
      });
    }

    for (const { session } of live.connected) {
      const [instances, failures, layers, interrupted] = await Promise.all([
        client.call<object[]>("list_instances", { session }),
        rowsFor(client, session, "Failed"),
        rowsFor(client, session, "LayerFailed"),
        rowsFor(client, session, "CommandInterrupted"),
      ]);

      const frames = await Promise.all(
        failures.map(async (row) => ({
          ...row,
          frame: await client.call<FailureFrame>("get_entry", { session, seq: row.seq }),
        })),
      );

      const commands = frames.filter(({ frame }) => frame.in === "command");
      data.push({ session, instances, failures: frames, layers, interrupted });

      if (commands.length === 0)
        checks.push({
          rule: "command-failed",
          status: "PASS",
          expected: "0 failed or defected Command runs",
          found: "0 in " + session,
          evidence,
        });

      if (frames.length + layers.length === 0)
        checks.push({
          rule: "instance-failed",
          status: "PASS",
          expected: "0 instance failure entries",
          found: "0 in " + session,
          evidence,
        });

      for (const row of commands) {
        const defect = row.frame.cause?.reasons.some(({ _tag }) => _tag === "Die");
        checks.push({
          rule: "command-failed",
          status: "FAIL",
          expected: "0 failed or defected Command runs",
          found: `${row.path ?? session} #${row.seq} ${row.label} (${defect ? "defected" : "failed"})`,
          evidence,
        });
      }

      for (const row of [...frames, ...layers])
        checks.push({
          rule: "instance-failed",
          status: "FAIL",
          expected: "0 instance failure entries",
          found: `${row.path ?? session} #${row.seq} ${row.label}`,
          evidence,
        });

      for (const row of interrupted)
        checks.push({
          rule: "command-interrupted",
          status: "WARN",
          expected: "interruption may be legitimate",
          found: `${row.path ?? session} #${row.seq} ${row.label}`,
          evidence,
        });
    }

    writeJson(evidence, { initial, live, data, gesture: gestureEvidence });

    return checks;
  });
}
