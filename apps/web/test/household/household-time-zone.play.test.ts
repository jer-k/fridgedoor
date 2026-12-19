import { expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Stream } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { HouseholdConnection } from "../../src/services/household-changes.ts";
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

      yield* play.expect(save).toBeDisabled();
      yield* play.expect(zone).toHaveValue("Asia/Tokyo");
      yield* play.click(HtmlLocator.role("button", { name: "Use current version" }));

      fixture.loseNextResponse();
      yield* play.click(save);
      yield* play.expect(Locator.text("Household time zone saved.")).toExist();
      expect(fixture.writes).toEqual([{ timeZone: "Asia/Tokyo", version: 1 }]);

      yield* play.change(zone, "");
      yield* play.click(save);
      expect(fixture.writes.at(-1)).toEqual({ timeZone: null, version: 2 });
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          fixture.layer,
          Layer.succeed(HouseholdConnection, Stream.fromQueue(changes)),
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
      yield* play
        .expect(
          Locator.text("Couldn’t refresh the household time zone. Showing the last known setting."),
        )
        .toExist();
      yield* play.expect(zone).toHaveValue("Asia/Tokyo");
      yield* play.expect(save).toBeDisabled();

      fixture.set({ timeZone: "America/Los_Angeles", version: 1 });
      yield* play.click(retry);
      yield* play.click(save);
      expect(fixture.writes).toEqual([{ timeZone: "Asia/Tokyo", version: 1 }]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          fixture.layer,
          Layer.succeed(HouseholdConnection, Stream.fromQueue(changes)),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);
