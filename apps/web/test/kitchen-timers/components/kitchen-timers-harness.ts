import { ListKitchenTimers } from "#kitchen-timers/queries/list-kitchen-timers";
import type { KitchenTimer, KitchenTimerList } from "@fridgedoor/domain/kitchen-timers";
import { Conflict } from "@fridgedoor/domain/shared";
import { Clock, Effect, Layer, Predicate, Queue, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { setImmediate } from "node:timers/promises";
import { TestClock } from "effect/testing";
import { Html } from "effect/ui/html";
import { TestHost } from "effect/ui/testing";
import { KitchenTimers } from "#kitchen-timers/components/kitchen-timers";
import { FinishedTimersNoDeps } from "#kitchen-timers/components/finished-timers";
import { KitchenTimersApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";

export const unit = 1000;

export const epoch = 1_800_000_000_000;

export const version = "20000000-0000-4000-a000-000000000001";

export const newerVersion = "20000000-0000-4000-a000-000000000002";

export function running(id: number, at: number, token = version): KitchenTimer {
  const deadline = (2 * id + 2) * unit;

  const details = {
    id: String(id),
    name: id === 1 ? "Oven" : "Beans",
    durationMs: deadline,
    version: token,
    deadlineMs: epoch + deadline,
  };

  return at < deadline
    ? { ...details, state: "running", remainingMs: deadline - at }
    : { ...details, state: "expired", remainingMs: 0 };
}

export const DimClock = Html.component({
  name: "TestKitchenTimerDimClock",
  props: Schema.Struct({ watching: Schema.Boolean, panel: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.children(
      h.props.panel && KitchenTimers(h, { props: {} }),
      h.props.watching &&
        FinishedTimersNoDeps(h, { key: "count", props: { refreshOnHouseholdChange: true } }),
      h.props.watching &&
        FinishedTimersNoDeps(h, {
          key: "guard",
          props: { refreshOnHouseholdChange: false, screensaverGuard: true },
        }),
    ),
});

interface Read {
  readonly lag?: number;
  readonly offset?: number;
  readonly status?: number;
  readonly at?: number;
}

export const timerHost = Effect.gen(function* () {
  const changes = yield* Queue.unbounded<"ready" | "changed">();
  const base = yield* Clock.Clock;
  let frozen: bigint | undefined;
  let slept = 0n;
  const monotonic = () => frozen ?? base.monotonicTimeNanosUnsafe() - slept;

  const overrides: Clock.Clock = {
    ...base,
    currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe(),
    currentTimeMillis: base.currentTimeMillis,
    currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
    currentTimeNanos: base.currentTimeNanos,
    monotonicTimeNanosUnsafe: monotonic,
    monotonicTimeNanos: Effect.sync(monotonic),
    sleep: (duration) => base.sleep(duration),
  };

  let live = [1, 2];
  let reads = 0;
  let nextRead: Read = {};
  let writeStatus = 503;
  let token = version;
  const writes: { path: string; body: unknown }[] = [];

  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      if (request.method === "GET") {
        reads++;
        const read = nextRead;
        nextRead = {};
        const lag = read.lag ?? 0;
        const at = read.at ?? Number(monotonic()) / 1_000_000 + (read.offset ?? 0);

        const body: typeof KitchenTimerList.Type = {
          serverNowMs: epoch + at,
          timers: live.map((id) => running(id, at, token)),
        };

        if (lag > 0) yield* Effect.sleep(lag);

        return HttpClientResponse.fromWeb(
          request,
          Response.json(body, { status: read.status ?? 200 }),
        );
      }

      if (!Predicate.isTagged(request.body, "Uint8Array"))
        throw new Error("Expected a timer JSON payload");
      writes.push({
        path: url.pathname,
        body: JSON.parse(request.body.text ?? new TextDecoder().decode(request.body.body)),
      });

      return HttpClientResponse.fromWeb(
        request,
        Response.json(writeStatus === 409 ? new Conflict({ id: "1" }) : {}, {
          status: writeStatus,
        }),
      );
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const transport = Layer.succeed(HttpClient.HttpClient, http);

  const tests = Layer.mergeAll(
    Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
    ListKitchenTimers.layer.pipe(Layer.provide(KitchenTimersApi.layer), Layer.provide(transport)),
    transport,
    TestHost.layer(),
  ).pipe(Layer.provideMerge(Layer.succeed(Clock.Clock, overrides)));

  return {
    tests,
    writes,
    reads: () => reads,
    remove: (id: number) => {
      live = live.filter((item) => item !== id);
    },
    nextRead: (read: Read) => {
      nextRead = read;
    },
    writeStatus: (status: number) => {
      writeStatus = status;
    },
    revise: () => {
      token = newerVersion;
    },
    signal: (event: "ready" | "changed") =>
      Queue.offer(changes, event).pipe(
        Effect.andThen(Effect.promise(() => setImmediate())),
        Effect.andThen(TestHost.settle),
      ),
    advance: (ms: number) => TestClock.adjust(ms).pipe(Effect.andThen(TestHost.settle)),
    sleepDevice: Effect.fnUntraced(function* (ms: number) {
      frozen = monotonic();
      yield* TestClock.adjust(ms);
      slept += BigInt(ms) * 1_000_000n;
      frozen = undefined;
      yield* TestHost.settle;
    }),
  };
});
