import { Effect, Predicate, Result } from "effect";
import type { Observation } from "everystate";
import { type completionFixture, modelDate } from "./task-completions-fixture.ts";

type Snapshot = Effect.Success<Effect.Success<ReturnType<typeof completionFixture>>["snapshot"]>;

type Status = "pending" | "done" | "skipped";

type Step =
  | {
      action: "Observe";
      params: [op: number, date: number, slot: number, actor: number, status: Status];
    }
  | { action: "Deliver"; params: [op: number, amended: boolean] }
  | {
      action: "Legacy";
      params: [date: number, slot: number, actor: number, status: Status, source: string];
    }
  | { action: "Star"; params: [date: number, slot: number] }
  | { action: "AdvanceDay" }
  | { action: "EditTask" }
  | { action: "EditActor"; params: [actor: number] };

export interface CompletionTraceEntry {
  readonly snapshot: Snapshot;
  readonly step?: Step;
  readonly response?: Result.Result<unknown, { readonly _tag: string }>;
}

const origin = Temporal.PlainDate.from(modelDate(1));

const dayNumber = (date: string) => origin.until(Temporal.PlainDate.from(date)).days + 1;

function versionIndex(history: string[], version: string) {
  const index = history.indexOf(version);

  if (index !== -1) return index;

  return history.push(version) - 1;
}

/** Project database rows, board reads and store responses into the bounded TLA+ workload. */
export function completionTrace(
  entries: readonly CompletionTraceEntry[],
  mode: "personal" | "cycle",
  operations: readonly string[],
): Observation[] {
  const slots = mode === "cycle" ? ["ada", "sam"] : ["ada"];
  const dates = mode === "cycle" ? [modelDate(1), modelDate(2), modelDate(3)] : ["once"];
  const keys = dates.flatMap((date) => slots.map((slot) => ({ date, slot, revisions: [""] })));
  const actorVersions: [string[], string[]] = [[], []];
  const taskVersions: string[] = [];

  return entries.map(({ step, snapshot, response }) => {
    const occurrence = snapshot.occurrences[0];

    if (occurrence === undefined) throw new Error("Expected the task on the captured board");

    const rows = keys.map(({ date, slot, revisions }) => {
      const matches = (row: { occurrence_key: string; slot: string }) =>
        row.occurrence_key === date && row.slot === slot;

      const completion = snapshot.completions.find(matches);
      const revision = snapshot.revisions.find(matches);

      const credit = snapshot.credit.find(
        (row) => row.occurrence_key === date && row.member_id === slot,
      );

      const receipt =
        revision?.operation_id == null ? 0 : operations.indexOf(revision.operation_id) + 1;

      if (revision?.operation_id != null && receipt === 0)
        throw new Error(`Unexpected task completion receipt ${revision.operation_id}`);

      return {
        status: completion?.status ?? "pending",
        actor: completion?.completed_by == null ? 0 : slots.indexOf(completion.completed_by) + 1,
        revision: versionIndex(revisions, revision?.version ?? ""),
        receipt,
        day: completion === undefined ? -1 : mode === "cycle" ? dayNumber(completion.local_day) : 0,
        finisher: completion?.cycle_finished === 1,
        credit: credit === undefined ? "none" : credit.starred_at === null ? "earned" : "starred",
      };
    });

    const memberVersion = (id: string, history: string[]) => {
      const member = snapshot.members.find((member) => member.id === id);

      if (member === undefined) throw new Error(`Missing member ${id} in the captured board`);

      return versionIndex(history, member.version);
    };

    const state = {
      rows,
      current:
        mode === "cycle"
          ? Math.max(...snapshot.occurrences.map((row) => dayNumber(row.occurrenceKey)))
          : 1,
      day: mode === "cycle" ? dayNumber(snapshot.localDay) : 0,
      taskVersion: versionIndex(taskVersions, occurrence.taskVersion),
      actors: {
        0: 0,
        1: memberVersion("ada", actorVersions[0]),
        2: memberVersion("sam", actorVersions[1]),
      },
      changes: snapshot.changes,
    };

    if (response === undefined) return { ...step, state };

    const outcome = Result.match(response, {
      onSuccess: () => "ok",
      onFailure: (failure) => (Predicate.isTagged(failure, "Conflict") ? "conflict" : "invalid"),
    });

    return { ...step, state: { ...state, outcome } };
  });
}
