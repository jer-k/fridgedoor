import { ListMembers } from "#members/queries/list-members";
import { GetSharedList } from "#lists/queries/get-shared-list";
import { ListsApi, MembersApi } from "#api/services/api";
import { expect, it } from "@effect/vitest";
import { NotFound } from "@fridgedoor/domain/shared";
import type { Countdown } from "@fridgedoor/domain/countdowns";
import { Clock, Context, Deferred, Effect, Fiber, Layer, Queue, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { AsyncResult } from "effect/reactivity";
import { TestClock } from "effect/testing";
import { Query } from "effect/ui";
import { conform, init } from "everystate";
import { householdChangesSpec } from "./household-changes-spec.ts";
import {
  householdChangesTrace,
  type ConnectionFrame,
  type Frame,
} from "./household-changes-trace.ts";
import { HouseholdConnection } from "#household-changes/services/household-changes";
import { CountdownsApi } from "#api/services/api";
import { ListCountdowns, type CountdownsReadFailed } from "#countdowns/queries/list-countdowns";

const encode = (value: string) => new TextEncoder().encode(value);

const ready = encode('data: "ready"\n\n');

const changed = encode('data: "changed"\n\n');

const keepalive = encode(": keepalive\n\n");

const observe = Effect.fnUntraced(function* (
  response: (attempt: number) => Stream.Stream<Uint8Array> | null,
  record?: (frame: ConnectionFrame) => void,
  onEvent?: (event: "ready" | "changed" | "disconnected") => Effect.Effect<void>,
) {
  const requests: Array<{ at: number; signal: AbortSignal }> = [];
  const closedAtDisconnect: boolean[] = [];
  const events = yield* Queue.unbounded<"ready" | "changed" | "disconnected">();

  const http = HttpClient.make((request, _url, signal) =>
    Effect.gen(function* () {
      requests.push({ at: yield* Clock.currentTimeMillis, signal });
      record?.({ kind: "request" });
      signal.addEventListener(
        "abort",
        () => {
          record?.({ kind: "aborted" });
        },
        { once: true },
      );
      const stream = response(requests.length);

      if (stream === null) return yield* Effect.never;

      const body = yield* Stream.toReadableStreamEffect(stream);
      record?.({ kind: "headers" });

      return HttpClientResponse.fromWeb(
        request,
        new Response(body, { headers: { "content-type": "text/event-stream" } }),
      );
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const services = yield* Layer.build(
    HouseholdConnection.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http))),
  );

  const connection = Context.get(services, HouseholdConnection);

  const subscriber = yield* connection.pipe(
    Stream.runForEach((event) =>
      Effect.gen(function* () {
        if (event === "disconnected")
          closedAtDisconnect.push(requests.at(-1)?.signal.aborted === true);
        record?.({ kind: "event", event });
        yield* Queue.offer(events, event);

        if (onEvent !== undefined) yield* onEvent(event);
      }),
    ),
    Effect.forkChild({ startImmediately: true }),
  );

  return { connection, subscriber, requests, events, closedAtDisconnect };
});

it.effect("aborts a silent header wait and reconnects after one second", () =>
  Effect.gen(function* () {
    const run = yield* observe((attempt) =>
      attempt === 1 ? null : Stream.succeed(ready).pipe(Stream.concat(Stream.never)),
    );

    yield* TestClock.adjust(44_999);
    expect(run.requests.map(({ at }) => at)).toEqual([0]);
    expect(run.requests[0]?.signal.aborted).toBe(false);
    yield* TestClock.adjust(1);
    expect(yield* Queue.clear(run.events)).toEqual(["disconnected"]);
    expect(run.closedAtDisconnect).toEqual([true]);
    yield* TestClock.adjust(1_000);
    expect(run.requests.map(({ at }) => at)).toEqual([0, 46_000]);
    expect(yield* Queue.clear(run.events)).toEqual(["ready"]);
  }),
);

it.effect(
  "counts comment bytes during healthy idle and resets backoff after that stable link goes silent",
  () =>
    Effect.gen(function* () {
      const run = yield* observe((attempt) => {
        if (attempt === 1) return Stream.succeed(ready);

        if (attempt === 2) {
          return Stream.succeed(ready).pipe(
            Stream.concat(Stream.fromEffect(Effect.sleep("15 seconds").pipe(Effect.as(keepalive)))),
            Stream.concat(Stream.fromEffect(Effect.sleep("15 seconds").pipe(Effect.as(keepalive)))),
            Stream.concat(Stream.fromEffect(Effect.sleep("15 seconds").pipe(Effect.as(keepalive)))),
            Stream.concat(Stream.never),
          );
        }

        return Stream.make(ready, changed).pipe(Stream.concat(Stream.never));
      });

      expect(yield* Queue.take(run.events)).toBe("ready");
      expect(yield* Queue.take(run.events)).toBe("disconnected");
      yield* TestClock.adjust(1_000);
      expect(yield* Queue.take(run.events)).toBe("ready");

      for (let i = 0; i < 3; i++) yield* TestClock.adjust(15_000);

      yield* TestClock.adjust(44_999);
      expect(run.requests).toHaveLength(2);
      expect(run.requests[1]?.signal.aborted).toBe(false);
      yield* TestClock.adjust(1);
      expect(yield* Queue.clear(run.events)).toEqual(["disconnected"]);
      expect(run.closedAtDisconnect).toEqual([true, true]);
      yield* TestClock.adjust(1_000);
      expect(run.requests.map(({ at }) => at)).toEqual([0, 1_000, 92_000]);
      expect(yield* Queue.take(run.events)).toBe("ready");
      expect(yield* Queue.take(run.events)).toBe("changed");
      expect(yield* Stream.runHead(run.connection)).toMatchObject({ value: "changed" });
      expect(run.requests).toHaveLength(3);
      yield* Fiber.interrupt(run.subscriber);
      expect(run.requests[2]?.signal.aborted).toBe(true);
    }),
);

it.effect("does not reset accumulated backoff for time spent waiting on a silent link", () =>
  Effect.gen(function* () {
    const run = yield* observe((attempt) =>
      attempt === 1
        ? Stream.succeed(ready)
        : Stream.succeed(ready).pipe(Stream.concat(Stream.never)),
    );

    expect(yield* Queue.take(run.events)).toBe("ready");
    expect(yield* Queue.take(run.events)).toBe("disconnected");
    yield* TestClock.adjust(1_000);
    expect(yield* Queue.clear(run.events)).toEqual(["ready"]);
    yield* TestClock.adjust(45_000);
    expect(yield* Queue.clear(run.events)).toEqual(["disconnected"]);
    yield* TestClock.adjust(1_999);
    expect(run.requests.map(({ at }) => at)).toEqual([0, 1_000]);
    yield* TestClock.adjust(1);
    expect(run.requests.map(({ at }) => at)).toEqual([0, 1_000, 48_000]);
  }),
);

it.effect("coalesces a reconnect for a slow subscriber and replays the latest change", () =>
  Effect.gen(function* () {
    const resumed = yield* Deferred.make<void>();
    const received = yield* Queue.unbounded<string>();
    const bytes = yield* Queue.unbounded<Uint8Array>();

    const run = yield* observe((attempt) =>
      attempt === 1
        ? Stream.succeed(ready).pipe(Stream.concat(Stream.never))
        : Stream.fromQueue(bytes),
    );

    expect(yield* Queue.take(run.events)).toBe("ready");

    yield* run.connection.pipe(
      Stream.runForEach((event) =>
        Queue.offer(received, event).pipe(
          Effect.andThen(event === "ready" ? Deferred.await(resumed) : Effect.void),
        ),
      ),
      Effect.forkChild({ startImmediately: true }),
    );
    expect(yield* Queue.take(received)).toBe("ready");

    yield* TestClock.adjust(45_000);
    expect(yield* Queue.take(run.events)).toBe("disconnected");
    expect(yield* Stream.runHead(run.connection)).toMatchObject({ value: "disconnected" });

    yield* TestClock.adjust(1_000);
    yield* Queue.offer(bytes, ready);
    expect(yield* Queue.take(run.events)).toBe("ready");
    yield* Queue.offer(bytes, changed);
    expect(yield* Queue.take(run.events)).toBe("changed");
    yield* Deferred.succeed(resumed, undefined);
    expect(yield* Queue.take(received)).toBe("changed");
    expect(yield* Stream.runHead(run.connection)).toMatchObject({ value: "changed" });
    expect(run.requests.map(({ at }) => at)).toEqual([0, 46_000]);
  }),
);

it.effect("conforms the observed request, abort and reconnect sequence", () =>
  Effect.gen(function* () {
    const frames: Frame[] = [];

    const run = yield* observe(
      (attempt) => (attempt === 1 ? null : Stream.succeed(ready).pipe(Stream.concat(Stream.never))),
      (frame) => frames.push(frame),
    );

    yield* TestClock.adjust(0);
    expect(run.requests).toHaveLength(1);
    frames.push({ kind: "silence" });
    yield* TestClock.adjust(45_000);
    expect(yield* Queue.clear(run.events)).toEqual(["disconnected"]);
    frames.push({ kind: "recovery" });
    yield* TestClock.adjust(1_000);
    expect(yield* Queue.take(run.events)).toBe("ready");

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const spec = householdChangesSpec("Reconnect");
    const trace = householdChangesTrace(frames);
    const result = conform({ ...spec, trace, hidden: 3 });
    expect(result.status, JSON.stringify({ trace, result }, null, 2)).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const corrupted = frames.map((frame): Frame =>
      frame.kind === "event" && frame.event === "ready" ? { ...frame, event: "changed" } : frame,
    );

    expect(conform({ ...spec, trace: householdChangesTrace(corrupted), hidden: 3 }).status).toBe(
      "mismatch",
    );
  }),
);

it.effect("conforms committed writes through body silence, reconnect and countdown refetch", () =>
  Effect.gen(function* () {
    const firstBody = yield* Queue.unbounded<Uint8Array>();
    const secondBody = yield* Queue.unbounded<Uint8Array>();
    const rendered = yield* Queue.unbounded<number>();
    const frames: Frame[] = [];
    let db = 0;
    let shown: number | undefined;
    let offline = false;
    let bodyOpen = false;
    let reachable = true;
    let failRead = false;
    let retryObserved = false;
    const failedRead = yield* Deferred.make<void>();

    const record = (frame: Frame) => {
      if (frame.kind === "event") offline = frame.event === "disconnected";

      if (frame.kind === "headers") bodyOpen = true;

      if (frame.kind === "aborted") bodyOpen = false;

      frames.push({
        ...frame,
        state: { db, shown, offline, phase: bodyOpen ? "body" : undefined },
      });
    };

    const commitWrite = Effect.gen(function* () {
      record({ kind: "write" });
      db++;
      record({ kind: "committed" });

      if (reachable) yield* Queue.offer(firstBody, changed);
    });

    const http = HttpClient.make((request) =>
      Effect.sync(() => {
        if (retryObserved) {
          record({ kind: "retryRead" });
          retryObserved = false;
        }

        record({ kind: "fetch" });

        if (failRead) {
          failRead = false;

          return HttpClientResponse.fromWeb(request, new Response(null, { status: 503 }));
        }

        return HttpClientResponse.fromWeb(
          request,
          Response.json([
            {
              id: "family",
              name: String(db),
              date: "2026-12-21",
              version: "4760ddf3-71a3-43ed-9e0a-c0d6d6a993aa",
            },
          ]),
        );
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    const services = yield* Layer.build(
      Layer.merge(
        Query.layer(),
        ListCountdowns.layer.pipe(
          Layer.provide(CountdownsApi.layer),
          Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
        ),
      ),
    );

    yield* ListCountdowns.changes({}).pipe(
      Stream.runForEach((result) =>
        Effect.gen(function* () {
          if (result.waiting) return;

          if (AsyncResult.isFailure(result)) {
            shown = Number(AsyncResult.getOrElse(result, () => [])[0]?.name);
            record({ kind: "failedRead" });
            retryObserved = true;
            yield* Deferred.succeed(failedRead, undefined);

            return;
          }

          if (!AsyncResult.isSuccess(result)) return;

          const value = result.value[0];
          expect(value).toBeDefined();
          shown = Number(value?.name);
          record({ kind: "rendered" });
          yield* Queue.offer(rendered, shown);
        }),
      ),
      Effect.provideContext(services),
      Effect.forkChild({ startImmediately: true }),
    );
    expect(yield* Queue.take(rendered)).toBe(0);

    const run = yield* observe(
      (attempt) => (reachable ? Stream.fromQueue(attempt === 1 ? firstBody : secondBody) : null),
      record,
      (event) =>
        event === "disconnected"
          ? Effect.void
          : ListCountdowns.invalidate({}).pipe(Effect.provideContext(services)),
    );

    yield* Queue.offer(firstBody, ready);
    expect(yield* Queue.take(run.events)).toBe("ready");
    expect(yield* Queue.take(rendered)).toBe(0);
    yield* commitWrite;
    expect(yield* Queue.take(run.events)).toBe("changed");
    expect(yield* Queue.take(rendered)).toBe(1);

    reachable = false;
    record({ kind: "silence" });
    yield* commitWrite;
    expect(shown).toBe(1);
    yield* TestClock.adjust(45_000);
    expect(yield* Queue.take(run.events)).toBe("disconnected");
    expect(run.closedAtDisconnect).toEqual([true]);

    reachable = true;
    record({ kind: "recovery" });
    yield* TestClock.adjust(1_000);
    failRead = true;
    yield* Queue.offer(secondBody, ready);
    expect(yield* Queue.take(run.events)).toBe("ready");
    yield* Deferred.await(failedRead);
    expect(shown).toBe(1);
    yield* TestClock.adjust("5 seconds");
    expect(yield* Queue.take(rendered)).toBe(2);

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const spec = householdChangesSpec("BodyDelivery");
    const trace = householdChangesTrace(frames);
    const result = conform({ ...spec, trace, hidden: 3 });
    expect(result.status, JSON.stringify({ trace, result }, null, 2)).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const stale = frames.map((frame, index) =>
      index === frames.length - 1 && frame.state !== undefined
        ? { ...frame, state: { ...frame.state, shown: 1 } }
        : frame,
    );

    const staleResult = conform({ ...spec, trace: householdChangesTrace(stale), hidden: 3 });
    expect(staleResult).toMatchObject({ status: "mismatch", line: frames.length });

    const abort = frames.findIndex((frame) => frame.kind === "aborted");
    const aborted = frames[abort];
    const disconnect = frames[abort + 1];
    const beforeAbort = frames[abort - 1];
    expect(disconnect).toMatchObject({ kind: "event", event: "disconnected" });
    expect(beforeAbort?.state?.phase).toBe("body");

    if (aborted === undefined || disconnect === undefined || beforeAbort?.state === undefined) {
      throw new Error("Expected the recorded open body and its disconnection");
    }

    const premature: Frame = {
      ...disconnect,
      state: { ...beforeAbort.state, offline: true },
    };

    const reordered = frames.toSpliced(abort, 2, premature, aborted);

    const prematureResult = conform({
      ...spec,
      trace: householdChangesTrace(reordered),
      hidden: 3,
    });

    expect(prematureResult).toMatchObject({ status: "mismatch", line: abort + 1 });
  }),
);

it.effect(
  "replaces a pending countdown read and recovers from a failed read without another household change",
  () =>
    Effect.gen(function* () {
      const wire = yield* Queue.unbounded<Uint8Array>();
      const run = yield* observe(() => Stream.fromQueue(wire));
      const staleRead = yield* Deferred.make<void>();
      const cancelled = yield* Deferred.make<void>();
      const cleanup = yield* Deferred.make<void>();
      const requests = yield* Queue.unbounded<number>();
      let attempt = 0;
      let name = "Before write";

      const http = HttpClient.make((request) =>
        Effect.gen(function* () {
          const number = ++attempt;
          const snapshot = name;
          yield* Queue.offer(requests, number);

          if (number === 2) {
            yield* Deferred.await(staleRead).pipe(
              Effect.onInterrupt(() =>
                Deferred.succeed(cancelled, undefined).pipe(
                  Effect.andThen(Deferred.await(cleanup)),
                ),
              ),
            );
          }

          const response =
            number === 4
              ? new Response(null, { status: 500 })
              : Response.json([
                  {
                    id: "family",
                    name: snapshot,
                    date: "2026-12-21",
                    version: "4760ddf3-71a3-43ed-9e0a-c0d6d6a993aa",
                  },
                ]);

          return HttpClientResponse.fromWeb(request, response);
        }),
      ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

      const query = Layer.merge(
        Query.layer(),
        ListCountdowns.layer.pipe(
          Layer.provide(CountdownsApi.layer),
          Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
        ),
      );

      const services = yield* Layer.build(query);

      const results =
        yield* Queue.unbounded<
          AsyncResult.AsyncResult<ReadonlyArray<Countdown>, CountdownsReadFailed>
        >();

      yield* ListCountdowns.changes({}).pipe(
        Stream.filter((result) => !result.waiting && !AsyncResult.isInitial(result)),
        Stream.runForEach((result) => Queue.offer(results, result)),
        Effect.provideContext(services),
        Effect.forkChild({ startImmediately: true }),
      );
      yield* run.connection.pipe(
        Stream.runForEach((event) =>
          event === "disconnected" ? Effect.void : ListCountdowns.invalidate({}),
        ),
        Effect.provideContext(services),
        Effect.forkChild({ startImmediately: true }),
      );

      expect(yield* Queue.take(requests)).toBe(1);
      expect(AsyncResult.getOrElse(yield* Queue.take(results), () => [])[0]?.name).toBe(
        "Before write",
      );
      yield* Queue.offer(wire, ready);
      expect(yield* Queue.take(requests)).toBe(2);

      name = "Committed write";
      yield* Queue.offer(wire, changed);
      yield* Deferred.await(cancelled);
      expect(yield* Queue.clear(requests)).toEqual([]);
      yield* Deferred.succeed(staleRead, undefined);
      yield* Deferred.succeed(cleanup, undefined);
      expect(yield* Queue.take(requests)).toBe(3);
      expect(AsyncResult.getOrElse(yield* Queue.take(results), () => [])[0]?.name).toBe(
        "Committed write",
      );

      name = "Latest write";
      yield* Queue.offer(wire, changed);
      expect(yield* Queue.take(requests)).toBe(4);
      const failed = yield* Queue.take(results);
      expect(AsyncResult.isFailure(failed)).toBe(true);
      expect(AsyncResult.getOrElse(failed, () => [])[0]?.name).toBe("Committed write");

      yield* TestClock.adjust(4_999);
      expect(yield* Queue.clear(requests)).toEqual([]);
      yield* TestClock.adjust(1);
      expect(yield* Queue.clear(requests)).toEqual([5]);
      expect(AsyncResult.getOrElse(yield* Queue.take(results), () => [])[0]?.name).toBe(
        "Latest write",
      );

      for (let i = 0; i < 4; i++) {
        yield* TestClock.adjust(15_000);
        yield* Queue.offer(wire, keepalive);
        yield* TestClock.adjust(0);
      }

      expect(run.requests).toHaveLength(1);
      expect(yield* Queue.clear(requests)).toEqual([]);
      expect(yield* Queue.clear(results)).toEqual([]);
    }),
);

it.effect(
  "a missing list stays idle until an invalidation, and unwatch cancels a transient retry",
  () =>
    Effect.gen(function* () {
      let requests = 0;
      let status = 404;
      const listId = "list";

      const http = HttpClient.make((request) =>
        Effect.sync(() => {
          requests++;
          const body = status === 404 ? new NotFound({ id: listId }) : null;

          return HttpClientResponse.fromWeb(request, Response.json(body, { status }));
        }),
      ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

      yield* Effect.gen(function* () {
        const results = yield* Queue.unbounded<unknown>();

        const watcher = yield* GetSharedList.changes({ listId }).pipe(
          Stream.filter((result) => AsyncResult.isFailure(result) && !result.waiting),
          Stream.runForEach((result) => Queue.offer(results, AsyncResult.error(result))),
          Effect.forkChild({ startImmediately: true }),
        );

        expect(yield* Queue.take(results)).toMatchObject({ value: { missing: true } });
        yield* TestClock.adjust("1 minute");
        expect(requests).toBe(1);

        status = 503;
        yield* GetSharedList.invalidate({ listId });
        expect(yield* Queue.take(results)).toMatchObject({ value: { missing: false } });
        expect(requests).toBe(2);
        yield* Fiber.interrupt(watcher);
        yield* TestClock.adjust("1 minute");
        expect(requests).toBe(2);
      }).pipe(
        Effect.provide(
          Layer.merge(
            Query.layer(),
            GetSharedList.layer.pipe(
              Layer.provide(ListsApi.layer),
              Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
            ),
          ),
        ),
      );
    }),
);

it.effect("times out a hung member read after 30 seconds and retries it", () =>
  Effect.gen(function* () {
    const requests = yield* Queue.unbounded<AbortSignal>();
    let attempts = 0;

    const http = HttpClient.make((request, _url, signal) =>
      ++attempts === 1
        ? Queue.offer(requests, signal).pipe(Effect.andThen(Effect.never))
        : Effect.succeed(HttpClientResponse.fromWeb(request, Response.json([]))),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    yield* Effect.gen(function* () {
      const results = yield* Queue.unbounded<string>();

      yield* ListMembers.changes({}).pipe(
        Stream.filter((result) => !result.waiting && !AsyncResult.isInitial(result)),
        Stream.runForEach((result) => Queue.offer(results, result._tag)),
        Effect.forkChild({ startImmediately: true }),
      );
      const first = yield* Queue.take(requests);
      yield* TestClock.adjust(29_999);
      expect(first.aborted).toBe(false);
      expect(yield* Queue.clear(results)).toEqual([]);
      yield* TestClock.adjust(1);
      expect(first.aborted).toBe(true);
      expect(yield* Queue.clear(results)).toEqual(["Failure"]);
      yield* TestClock.adjust("5 seconds");
      expect(yield* Queue.clear(results)).toEqual(["Success"]);
      expect(attempts).toBe(2);
    }).pipe(
      Effect.provide(
        Layer.merge(
          Query.layer(),
          ListMembers.layer.pipe(
            Layer.provide(MembersApi.layer),
            Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
          ),
        ),
      ),
    );
  }),
);
