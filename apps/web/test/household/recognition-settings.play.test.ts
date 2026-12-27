import { assert, expect, it } from "@effect/vitest";
import { Conflict } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import type { TaskRecognition } from "@fridgedoor/domain/task-recognition";
import { OnceSchedule, type Task } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Predicate, Queue, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RecognitionSettings } from "../../src/household/recognition-settings.ts";

const member = Member.make({ id: "ada", name: "Ada", colour: "blue", version: "member-1" });

const task: Task = {
  id: "dishes",
  title: "Put dishes away",
  version: "task-1",
  schedule: OnceSchedule.make({}),
  assignees: [member.id],
  completion: "each",
  partsOfDay: ["evening"],
  position: 0,
};

const completion: TaskRecognition = {
  taskId: task.id,
  memberId: member.id,
  occurrenceKey: "once",
  partOfDay: "evening",
  completionVersion: "00000000-0000-4000-8000-000000000001",
  recognitionVersion: "00000000-0000-4000-8000-000000000010",
  completedAt: "2026-12-12T19:30:00Z",
  starredAt: null,
};

const credited: TaskRecognition = {
  ...completion,
  recognitionVersion: "00000000-0000-4000-8000-000000000011",
  starredAt: "2026-12-12T20:00:00Z",
};

const button = (name: string) => HtmlLocator.role("button", { name });

const review = button("Review Put dishes away for Ada");

const alert = HtmlLocator.role("alert");

const readBody = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

const fixture = Effect.fnUntraced(function* () {
  const events = yield* Queue.unbounded<Uint8Array>();
  const writes: string[] = [];

  const state = {
    reads: 0,
    streams: 0,
    completions: [completion],
    members: [member],
    tasks: [task],
    response: new Response(null, { status: 503 }),
  };

  const client = HttpClient.make((request, { pathname }) =>
    Effect.gen(function* () {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      switch (pathname) {
        case "/api/changes": {
          state.streams++;
          const body = yield* Stream.toReadableStreamEffect(Stream.fromQueue(events));

          return respond(new Response(body, { headers: { "content-type": "text/event-stream" } }));
        }

        case "/api/task-recognition": {
          if (request.method === "GET") {
            state.reads++;

            return respond(Response.json(state.completions));
          }

          assert.equal(request.method, "PUT");
          assert(Predicate.isTagged(request.body, "Uint8Array"));
          writes.push(new TextDecoder().decode(request.body.body));

          return respond(state.response.clone());
        }

        case "/api/tasks":
          return respond(Response.json(state.tasks));
        case "/api/members":
          return respond(Response.json(state.members));
        default:
          return yield* Effect.die(`Unexpected request: ${pathname}`);
      }
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const changed = Queue.offer(events, new TextEncoder().encode('data: "changed"\n\n')).pipe(
    Effect.andThen(Effect.yieldNow),
    Effect.andThen(TestHost.settle),
  );

  return { state, writes, changed, http: Layer.succeed(HttpClient.HttpClient, client) };
});

it.effect("queries on demand and retries exact star writes after lost replies", () =>
  Effect.gen(function* () {
    const { state, writes, changed, http } = yield* fixture();
    state.completions = [];

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RecognitionSettings, { timeZone: "UTC" });

      yield* play
        .expect(HtmlLocator.role("heading", { name: "Household stars", level: 3 }))
        .toExist();
      expect(state.reads).toBe(0);
      expect(state.streams).toBe(0);
      yield* play.click(button("Review stars"));
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Stars by member", level: 3 }))
        .toExist();
      yield* play.expect(Locator.text("No new personal task completions to review yet.")).toExist();
      yield* play
        .expect(
          Locator.text("Personal tasks completed after the household server upgrade appear here."),
        )
        .toExist();
      state.completions = [completion];
      yield* changed;
      yield* play.expect(Locator.text("Evening")).toExist();
      yield* play.expect(Locator.attr("datetime", completion.completedAt)).toExist();
      yield* play.click(review);
      expect(writes).toEqual([]);

      yield* play.click(button("Award 1 star"));
      yield* play.expect(alert).toHaveText(/Couldn’t confirm the change/);
      state.completions = [credited];
      state.response = Response.json(credited);
      yield* changed;

      yield* play.click(button("Retry award"));
      const { completedAt: _, starredAt: _starredAt, ...target } = completion;
      expect(writes[0]).toBe(writes[1]);
      expect(writes.map((body) => readBody(body))).toEqual([
        { ...target, starred: true },
        { ...target, starred: true },
      ]);
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Star awarded.");
      yield* play.expect(button("Remove star")).toBeAbsent();
      yield* play.click(button("Back"));
      yield* play.expect(Locator.text("1 star", { exact: true })).toExist();
      yield* play.click(review);
      yield* play.expect(button("Remove star")).toExist();
      yield* play.expect(button("Close")).toBeAbsent();

      state.response = new Response(null, { status: 503 });
      yield* play.click(button("Remove star"));
      yield* play.expect(alert).toHaveText(/Couldn’t confirm the change/);

      const removed = {
        ...credited,
        recognitionVersion: "00000000-0000-4000-8000-000000000012",
        starredAt: null,
      };

      state.completions = [removed];
      state.response = Response.json(removed);
      yield* changed;
      yield* play.click(button("Retry removal"));
      const { completedAt: _completedAt, starredAt: _removedAt, ...removalTarget } = credited;
      expect(writes).toHaveLength(4);
      expect(writes[2]).toBe(writes[3]);
      expect(writes.slice(2).map((body) => readBody(body))).toEqual([
        { ...removalTarget, starred: false },
        { ...removalTarget, starred: false },
      ]);
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Star removed.");
      yield* play.click(button("Back"));
      yield* play.expect(Locator.text("0 stars", { exact: true })).toExist();
      yield* play.click(button("Close"));

      const reads = state.reads;
      yield* changed;
      expect(state.reads).toBe(reads);
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "refuses stale removal and clears eligibility when a completion or member disappears",
  () =>
    Effect.gen(function* () {
      const { state, writes, changed, http } = yield* fixture();
      state.completions = [credited];
      state.response = Response.json(new Conflict({ id: task.id }), { status: 409 });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RecognitionSettings, { timeZone: "UTC" });
        yield* play.click(button("Review stars"));
        yield* play.click(review);
        yield* play.click(button("Remove star"));
        yield* play.expect(alert).toHaveText(/Go back and review/);
        yield* play.expect(button("Remove star")).toHaveAttribute("aria-disabled", "true");
        yield* play.click(button("Remove star"));
        yield* play.expectIgnored();
        expect(writes).toHaveLength(1);
        expect(readBody(writes[0])).toMatchObject({
          completionVersion: credited.completionVersion,
          recognitionVersion: credited.recognitionVersion,
          starred: false,
        });

        state.completions = [
          { ...credited, recognitionVersion: "00000000-0000-4000-8000-000000000012" },
        ];
        yield* changed;
        yield* play.expect(button("Remove star")).toHaveAttribute("aria-disabled", "true");
        yield* play.click(button("Back"));
        yield* play.click(review);

        state.completions = [
          { ...completion, completionVersion: "00000000-0000-4000-8000-000000000002" },
        ];
        yield* changed;
        yield* play.expect(alert).toHaveText(/Go back and review/);
        yield* play.expect(button("Remove star")).toHaveAttribute("aria-disabled", "true");
        yield* play.click(button("Remove star"));
        yield* play.expectIgnored();
        yield* play.click(button("Back"));
        yield* play.expect(Locator.text("0 stars credited")).toExist();
        yield* play.click(review);
        yield* play.expect(button("Award 1 star")).toBeDisabled(false);
        yield* play.click(button("Back"));

        state.members = [];
        state.tasks = [];
        yield* changed;
        yield* play.expect(Locator.text("Unavailable task")).toExist();
        yield* play.expect(Locator.text("Unavailable member (ada)")).toHaveCount(2);
        yield* play.expect(review).toBeAbsent();
        expect(writes).toHaveLength(1);
      }).pipe(Effect.provide(http));
    }).pipe(Effect.provide(TestHost.layer())),
);
