import { conform, init, type Observation } from "everystate";
import { outageProbes } from "#components/app-shell/outage-probe";
import { outageDisplaySpec } from "./outage-display-spec.ts";
import { ReadOutageOwner } from "#components/read-outage-notice";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { DinnerReadFailed } from "#meals/queries/dinner-read-failed";
import { GetDinnerDay } from "#meals/queries/get-dinner-day";
import { ListMembers } from "#members/queries/list-members";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { BoardReadFailed } from "#tasks/queries/board-read-failed";
import { expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Schema, Stream } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AppRoute } from "#routes";
import {
  HouseholdChanges,
  HouseholdConnection,
} from "#household-changes/services/household-changes";
import { wallIdleReturnLayer } from "#components/app-shell/wall-idle-return";
import { AppShellNoDeps } from "#components/app-shell/app-shell";
import {
  TodayDashboardNoDeps,
  RefreshToday,
  WriteTodayChore,
} from "#today/components/today-dashboard";
import {
  emptyCountdowns,
  emptyDepartures,
  noWeather,
} from "../../today/components/today-fixtures.ts";

const timeZone = "America/Los_Angeles";

const beforeMidnight = Date.parse("2026-12-22T07:59:00Z");

const AppShell = AppShellNoDeps.pipe(Component.provide(wallIdleReturnLayer));

const TodayInShell = Html.component({
  name: "TodayInShell",
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    ReadOutageOwner(h, {
      view: ({ outage }) =>
        AppShell(h, {
          props: { route: AppRoute.Today({ search: {} }), outageTimeZone: timeZone, outage },
          slots: { content: TodayDashboardNoDeps(h, { props: { timeZone, locale: "en-US" } }) },
        }),
    }),
});

const outage = Locator.className("read-outage");

const notice = Locator.inside(outage, Locator.attr("role", "status"));

const dinner = Locator.text("Soup", { exact: true });

const error = Locator.text("Couldn’t load today’s calendar.", { exact: true });

const todayLayer = Layer.mergeAll(
  TestHost.layer(),
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(() => Effect.never),
  ),
  Layer.succeed(HouseholdConnection, Stream.never),
  Layer.succeed(HouseholdChanges, Stream.never),
  RefreshToday.layer,
  emptyDepartures,
  emptyCountdowns,
  noWeather,
  ListCalendars.toLayer(() => Effect.succeed([])),
  ListMembers.toLayer(() => Effect.succeed([])),
  ListEventOccurrences.toLayer(() => Effect.fail(new CalendarReadFailed({ permanent: true }))),
  ListTaskOccurrences.toLayer(() => Effect.fail(new BoardReadFailed({ permanent: true }))),
  WriteTodayChore.toLayer(() => Effect.die("Unexpected write")),
);

const dinnerOn = (date: string) => ({
  date,
  version: "e0417471-97e1-4307-8b66-9f9c8daa6ad3",
  dinner: { kind: "text" as const, text: date === "2026-12-21" ? "Soup" : "Tacos" },
});

it.effect(
  "retains one Today section, shows another section’s error, and never carries dinner across midnight",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(beforeMidnight);
      let failed = false;
      let dinnerReads = 0;

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TodayInShell, {});
        yield* play.expect(dinner).toExist();
        yield* play.expect(error).toExist();
        const trace: Observation[] = [{ state: { requested: 1, shown: [1, 0], notice: 0 } }];

        failed = true;
        yield* play.click(HtmlLocator.role("button", { name: "Retry calendar" }));
        expect(dinnerReads, TestHost.formatTimeline(play.root.log())).toBe(2);
        yield* play.expect(dinner).toExist();
        yield* play.expect(error).toExist();
        yield* play.expect(notice).toHaveText("Can’t reach the server. Last updated 11:59 PM.");
        trace.push({ state: { requested: 1, shown: [1, 0], notice: 1 } });

        yield* TestClock.adjust("5 seconds");
        yield* play.expect(notice).toHaveText("Can’t reach the server. Last updated 11:59 PM.");
        yield* TestClock.adjust("55 seconds");
        yield* play.expect(dinner).toBeAbsent();
        yield* play.expect(Locator.text("Couldn’t load dinner", { exact: true })).toExist();
        yield* play.expect(notice).toHaveText("");
        trace.push({ state: { requested: 2, shown: [0, 0], notice: 0 } });

        failed = false;
        yield* TestClock.adjust("5 seconds");
        yield* play.expect(Locator.text("Tacos", { exact: true })).toExist();
        yield* play.expect(notice).toHaveText("");
        trace.push({ state: { requested: 2, shown: [2, 0], notice: 0 } });

        if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
        yield* Effect.promise(() => init());
        const spec = outageDisplaySpec("Display");
        const result = conform({ ...spec, trace, hidden: 2 });
        expect(result.status, JSON.stringify(result)).toBe("conforms");

        const corrupted = [
          trace[0]!,
          trace[1]!,
          { state: { requested: 2, shown: [1, 0], notice: 1 } },
        ];

        expect(conform({ ...spec, trace: corrupted, hidden: 2 }).status).toBe("mismatch");
      }).pipe(
        Effect.provide(
          Layer.merge(
            todayLayer,
            GetDinnerDay.toLayer(({ date }) =>
              Effect.suspend(() => {
                dinnerReads++;

                return failed
                  ? Effect.fail(new DinnerReadFailed({ unreachable: true }))
                  : Effect.succeed(dinnerOn(date));
              }),
            ),
          ),
        ),
      );
    }),
  120_000,
);

it.effect("hides yesterday's dinner at midnight while the server does not answer", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(beforeMidnight);
    let hanging = false;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayInShell, {});
      yield* play.expect(dinner).toExist();

      hanging = true;
      yield* TestClock.adjust("1 minute");
      yield* play.expect(dinner).toBeAbsent();
      yield* play.expect(Locator.text("Loading dinner…", { exact: true })).toExist();
      yield* play.expect(notice).toHaveText("");
    }).pipe(
      Effect.provide(
        Layer.merge(
          todayLayer,
          GetDinnerDay.toLayer(({ date }) =>
            Effect.suspend(() => (hanging ? Effect.never : Effect.succeed(dinnerOn(date)))),
          ),
        ),
      ),
    );
  }),
);

it.effect(
  "cancels the short loss and only probes once during a longer loss",
  () =>
    Effect.gen(function* () {
      const inbox = yield* Queue.unbounded<"ready" | "changed" | "disconnected">();
      const probes = yield* Queue.unbounded<void>();
      yield* outageProbes(Stream.fromQueue(inbox)).pipe(
        Stream.runForEach(() => Queue.offer(probes, undefined)),
        Effect.forkChild({ startImmediately: true }),
      );

      const observations: Observation[] = [];

      for (const input of [
        { event: "disconnected", wait: 5_000, state: "disconnected", ticks: 1, expected: 0 },
        { event: "ready", wait: 5_000, state: "connected", ticks: 1, expected: 0 },
        { event: "disconnected", wait: 5_000, state: "disconnected", ticks: 1, expected: 0 },
        { event: "disconnected", wait: 5_000, state: "disconnected", ticks: 2, expected: 1 },
        { event: "disconnected", wait: 15_000, state: "disconnected", ticks: 2, expected: 0 },
      ] as const) {
        yield* Queue.offer(inbox, input.event);
        yield* TestClock.adjust(input.wait);
        const count = (yield* Queue.clear(probes)).length;
        expect(count).toBe(input.expected);

        if (observations.length < 4) {
          observations.push({
            state: {
              state: input.state,
              ticks: input.ticks,
              probes: count,
            },
          });
        }
      }

      if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
      const spec = outageDisplaySpec("Probe");
      yield* Effect.promise(() => init());
      const result = conform({ ...spec, trace: observations, hidden: 2 });
      expect(result.status, JSON.stringify(result)).toBe("conforms");

      const corrupted = [
        { state: { state: "disconnected", ticks: 1, probes: 1 } },
        ...observations,
      ];

      expect(conform({ ...spec, trace: corrupted, hidden: 2 }).status).toBe("mismatch");
    }),
  120_000,
);
