import { ListCalendars, ListEventOccurrences, CalendarReadFailed } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { expect, it } from "@effect/vitest";
import { type Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Deferred, Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import { RefreshToday, TodayDashboardNoDeps } from "../../src/today/today-dashboard.ts";
import { allDay, timed } from "./today-fixtures.ts";

const props = { timeZone: "America/Los_Angeles", locale: "en-US", density: "wall" } as const;

const midnight = Date.parse("2026-12-02T08:00:00Z");

const baseCalendar: typeof StoredCalendar.Type = {
  value: { id: "family", name: "Family", colour: "#27634c", timeZone: props.timeZone },
  ownerId: "ada",
  source: "local",
  version: "1",
};

const eventButton = (name: RegExp) => HtmlLocator.role("button", { name });

it.effect("refreshes occurrences, calendar ownership and members on ready and changed", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(Date.parse("2026-12-01T18:00:00Z"));
    const changes = yield* Queue.unbounded<"ready" | "changed">();
    const names = ["Ada", "Lee", "June"];
    const titles = ["Pickup", "Library pickup", "Station pickup"];
    let revision = 0;
    let opened = 0;
    let closed = 0;

    const changeStream = Stream.unwrap(
      Effect.acquireRelease(
        Effect.sync(() => {
          opened++;

          return Stream.fromQueue(changes);
        }),
        () =>
          Effect.sync(() => {
            closed++;
          }),
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      yield* play.expect(HtmlLocator.role("heading", { name: /^Pickup$/ })).toExist();
      yield* play.expect(Locator.text("Ada")).toExist();

      for (const [index, signal] of (["ready", "changed"] as const).entries()) {
        revision = index + 1;
        yield* Queue.offer(changes, signal);
        yield* TestHost.settle;
        yield* play.expect(HtmlLocator.role("heading", { name: titles[revision] })).toExist();
        yield* play.expect(Locator.text(names[revision] ?? "")).toExist();
      }

      expect(opened).toBe(1);
      expect(closed).toBe(0);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          Layer.succeed(HouseholdChanges, changeStream),
          ListCalendars.toLayer(() =>
            Effect.sync(() => [{ ...baseCalendar, ownerId: `owner-${revision}` }]),
          ),
          ListMembers.toLayer(() =>
            Effect.sync(() => [
              {
                id: `owner-${revision}`,
                name: names[revision] ?? "",
                colour: "#27634c",
                version: "1",
              },
            ]),
          ),
          ListEventOccurrences.toLayer(() =>
            Effect.sync(() => [
              timed(titles[revision] ?? "", "2026-12-01T18:10:00Z", "2026-12-01T18:30:00Z"),
            ]),
          ),
        ),
      ),
      Effect.scoped,
    );

    expect(closed).toBe(1);
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("drops the old day at midnight and ignores its late in-flight refresh", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight - 1000);
    const changes = yield* Queue.unbounded<"changed">();
    const older = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const newer = yield* Deferred.make<ReadonlyArray<Occurrence>>();
    const continued = allDay("Old calendar entry", "2026-12-01", "2026-12-03");
    const stale = allDay("Stale refresh", "2026-12-01", "2026-12-03");
    const fresh = allDay("New calendar entry", "2026-12-02", "2026-12-03");
    let oldReads = 0;
    let oldFinished = false;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      yield* play.expect(eventButton(/Old calendar entry/)).toExist();
      yield* play.click(eventButton(/Old calendar entry/));
      yield* play.expect(HtmlLocator.role("dialog", { name: "Old calendar entry" })).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Close" }));
      yield* play.click(eventButton(/Tuesday, December 1/));
      yield* play.expect(HtmlLocator.role("dialog", { name: /^Schedule for Tuesday/ })).toExist();
      yield* play.click(HtmlLocator.role("button", { name: "Close" }));
      yield* Queue.offer(changes, "changed");
      yield* TestHost.settle;
      expect(oldReads).toBe(2);

      yield* TestClock.adjust(1000);
      yield* play.expect(Locator.text("Loading today’s calendar…")).toExist();
      yield* play.expect(eventButton(/Old calendar entry/)).toBeAbsent();

      yield* Deferred.succeed(newer, [fresh]);
      yield* play.expect(eventButton(/New calendar entry/)).toExist();
      yield* Deferred.succeed(older, [stale]);
      yield* TestHost.settle;
      expect(oldFinished).toBe(true);
      yield* play.expect(eventButton(/New calendar entry/)).toExist();
      yield* play.expect(eventButton(/Stale refresh/)).toBeAbsent();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
          ListCalendars.toLayer(() => Effect.succeed([baseCalendar])),
          ListMembers.toLayer(() => Effect.succeed([])),
          ListEventOccurrences.toLayer(({ from }) => {
            if (from === "2026-12-02T08:00:00Z") return Deferred.await(newer);

            return Effect.suspend(() => {
              oldReads++;

              return oldReads === 1
                ? Effect.succeed([continued])
                : Deferred.await(older).pipe(
                    Effect.tap(() =>
                      Effect.sync(() => {
                        oldFinished = true;
                      }),
                    ),
                  );
            });
          }),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("shows the load failure and retries to an empty day", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(midnight);
    let unavailable = true;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TodayDashboardNoDeps, props);
      yield* play.expect(HtmlLocator.role("alert")).toHaveText("Couldn’t load today’s calendar.");
      unavailable = false;
      yield* play.click(HtmlLocator.role("button", { name: "Try again" }));
      yield* play.expect(Locator.text("Nothing is scheduled today.")).toExist();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          RefreshToday.layer,
          Layer.succeed(HouseholdChanges, Stream.never),
          ListCalendars.toLayer(() => Effect.succeed([])),
          ListMembers.toLayer(() => Effect.succeed([])),
          ListEventOccurrences.toLayer(() =>
            Effect.suspend(() =>
              unavailable ? Effect.fail(new CalendarReadFailed()) : Effect.succeed([]),
            ),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);
