import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import { TimeZoneExample, timeZoneFixture } from "./household-time-zone.cases.ts";

const zone = HtmlLocator.role("combobox", { name: "Time zone" });

const save = HtmlLocator.role("button", { name: "Save time zone" });

const retry = HtmlLocator.role("button", { name: "Retry time zone" });

it.effect("reviews a peer version and confirms a lost response without writing again", () =>
  Effect.gen(function* () {
    const fixture = timeZoneFixture({ timeZone: null, version: 0 });
    const changes = yield* Queue.unbounded<"changed">();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TimeZoneExample, {});
      yield* play.change(zone, "Asia/Tokyo");

      fixture.set({ timeZone: "America/Los_Angeles", version: 1 });
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;

      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.expect(zone).toHaveValue("Asia/Tokyo");
      yield* play.click(HtmlLocator.role("button", { name: "Keep my choice" }));

      fixture.loseNextResponse();
      yield* play.click(save);
      yield* play.expect(Locator.text("Household time zone saved.")).toExist();
      expect(fixture.writes).toEqual([{ timeZone: "Asia/Tokyo", version: 1 }]);

      fixture.set({ timeZone: "Europe/Paris", version: 3 });
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(zone).toHaveValue("Europe/Paris");
      yield* play.expect(HtmlLocator.role("alert")).toBeAbsent();
      yield* play.change(zone, "");
      yield* play.click(save);
      expect(fixture.writes.at(-1)).toEqual({ timeZone: null, version: 3 });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          fixture.layer,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);

it.effect("retries the first read and preserves the selected draft through a failed refresh", () =>
  Effect.gen(function* () {
    const fixture = timeZoneFixture(null);
    const changes = yield* Queue.unbounded<"changed">();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TimeZoneExample, { density: "wall" });
      yield* play.expect(zone).toBeAbsent();
      fixture.set({ timeZone: "America/Los_Angeles", version: 1 });

      yield* play.click(retry);
      yield* play.change(zone, "Asia/Tokyo");
      fixture.set(null);
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play
        .expect(
          Locator.text("Couldn’t refresh the household time zone. Showing the last known setting."),
        )
        .toExist();
      yield* play.expect(zone).toHaveValue("Asia/Tokyo");
      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");

      fixture.set({ timeZone: "America/Los_Angeles", version: 1 });
      yield* play.click(retry);
      yield* play.click(save);
      expect(fixture.writes).toEqual([{ timeZone: "Asia/Tokyo", version: 1 }]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          fixture.layer,
          Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);

it.effect("keeps the retry button enabled while an automatic retry is in flight", () =>
  Effect.gen(function* () {
    let attempts = 0;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TimeZoneExample, {});
      yield* play.expect(retry).toBeDisabled(false);

      yield* TestClock.adjust("5 seconds");
      yield* TestHost.settle;
      expect(attempts).toBe(2);
      yield* play.expect(retry).toBeDisabled(false);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          timeZoneFixture(null).layer,
          Layer.succeed(HouseholdChanges, Stream.never),
          GetHouseholdTimeZone.toLayer(() =>
            Effect.suspend(() =>
              ++attempts === 1 ? Effect.fail("unavailable" as const) : Effect.never,
            ),
          ),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);
