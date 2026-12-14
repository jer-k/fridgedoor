import { expect, it } from "@effect/vitest";
import { Conflict } from "@fridgedoor/domain/shared";
import { TaskCompletionGuard, type TaskCompletionTarget } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TasksApi } from "../../src/services/api.ts";
import { WriteTodayChore } from "../../src/today/today-dashboard.ts";

const timeZone = "America/Los_Angeles";

const observed = { taskVersion: "task-1", slotVersion: "slot-1", actorVersion: null };

it.effect(
  "writes to the typed completion API with the display zone and exact slot identity",
  () => {
    const calls: Array<{ method: string; query: Record<string, string>; body: unknown }> = [];
    const guards: Array<TaskCompletionGuard> = [];

    const http = HttpClient.make((request, url) =>
      Effect.sync(() => {
        expect(url.pathname).toBe("/api/task-completions");

        const body: unknown = Predicate.isTagged("Uint8Array")(request.body)
          ? JSON.parse(new TextDecoder().decode(request.body.body))
          : null;

        const { guard, ...query } = Object.fromEntries(url.searchParams);
        guards.push(Schema.decodeUnknownSync(Schema.fromJsonString(TaskCompletionGuard))(guard));
        calls.push({ method: request.method, query, body });

        const response =
          request.method === "PUT" ? Response.json(body) : new Response(null, { status: 204 });

        return HttpClientResponse.fromWeb(request, response);
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    const api = TasksApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

    return Effect.gen(function* () {
      const shared: TaskCompletionTarget = {
        taskId: "water plants",
        occurrenceKey: "2026-11-29",
        partOfDay: null,
        memberId: null,
      };

      const personal: TaskCompletionTarget = {
        taskId: "bins",
        occurrenceKey: "D:2026-12-01",
        partOfDay: "evening",
        memberId: "ada",
      };

      for (const target of [shared, personal]) {
        const snapshot = {
          ...observed,
          slotVersion: target.memberId === null ? "shared-slot" : "personal-slot",
          actorVersion: target.memberId === null ? null : "ada-1",
        };

        for (const status of ["done", "undo"] as const) {
          yield* WriteTodayChore.make({
            slotId: target.taskId,
            target,
            status,
            timeZone,
            observed: snapshot,
          }).effect;
        }
      }

      expect(calls).toEqual([
        { method: "PUT", query: { timeZone }, body: { ...shared, status: "done" } },
        {
          method: "DELETE",
          query: { timeZone, taskId: shared.taskId, occurrenceKey: shared.occurrenceKey },
          body: null,
        },
        { method: "PUT", query: { timeZone }, body: { ...personal, status: "done" } },
        { method: "DELETE", query: { timeZone, ...personal }, body: null },
      ]);
      expect(new Set(guards.map(({ operationId }) => operationId)).size).toBe(4);
      expect(
        guards.map(({ taskVersion, slotVersion, actorVersion }) => ({
          taskVersion,
          slotVersion,
          actorVersion,
        })),
      ).toEqual([
        { ...observed, slotVersion: "shared-slot" },
        { ...observed, slotVersion: "shared-slot" },
        { ...observed, slotVersion: "personal-slot", actorVersion: "ada-1" },
        { ...observed, slotVersion: "personal-slot", actorVersion: "ada-1" },
      ]);
    }).pipe(Effect.provide(WriteTodayChore.layer.pipe(Layer.provide(api))));
  },
);

it.effect("reports a conflict separately from an unavailable write", () => {
  const conflict = Schema.encodeSync(Schema.toCodecJson(Conflict))(new Conflict({ id: "bins" }));

  const http = HttpClient.make((request) =>
    Effect.sync(() =>
      HttpClientResponse.fromWeb(
        request,
        request.method === "DELETE"
          ? Response.json(conflict, { status: 409 })
          : new Response(null, { status: 500 }),
      ),
    ),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const api = TasksApi.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));

  const args = {
    slotId: "bins",
    target: { taskId: "bins", occurrenceKey: "2026-11-29", partOfDay: null },
    timeZone,
    observed,
  } as const;

  return Effect.gen(function* () {
    expect(yield* Effect.flip(WriteTodayChore.make({ ...args, status: "undo" }).effect)).toBe(
      "conflict",
    );
    expect(yield* Effect.flip(WriteTodayChore.make({ ...args, status: "done" }).effect)).toBe(
      "unavailable",
    );
  }).pipe(Effect.provide(WriteTodayChore.layer.pipe(Layer.provide(api))));
});
