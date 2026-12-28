import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import type { Observation } from "everystate";
import { HouseholdChanges } from "../../src/services/household-changes.ts";
import { TimeZoneExample, timeZoneFixture } from "./household-time-zone.cases.ts";
import { conformHousehold } from "./members-time-zone-spec.ts";

const zone = HtmlLocator.role("combobox", { name: "Time zone" });

const save = HtmlLocator.role("button", { name: "Save time zone" });

const retry = HtmlLocator.role("button", { name: "Try again to load the household time zone" });

const pick = (play: Pick<HtmlPlay.HtmlPlay<unknown, unknown, never>, "click">, name: string) =>
  play.click(zone).pipe(Effect.andThen(play.click(HtmlLocator.role("option", { name }))));

it.effect("reviews a peer version and confirms a lost response without writing again", () =>
  Effect.gen(function* () {
    const fixture = timeZoneFixture({ timeZone: null, version: 0 });
    const changes = yield* Queue.unbounded<"changed">();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TimeZoneExample, {});
      const trace: Observation[] = [{ state: { version: 0 } }];
      yield* pick(play, "Asia/Tokyo");
      trace.push({ action: "Choose", params: ["B"] });

      fixture.set({ timeZone: "America/Los_Angeles", version: 1 });
      trace.push({ action: "Save", params: ["A", 0] });
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;

      yield* play.expect(save).toHaveAttribute("aria-disabled", "true");
      yield* play.submit(zone);
      expect(fixture.writes).toEqual([]);
      yield* play.expect(zone).toHaveText("Asia/Tokyo");
      yield* play.click(HtmlLocator.role("button", { name: "Keep my choice" }));
      trace.push({ action: "Keep" });

      fixture.loseNextResponse();
      yield* play.click(save);
      yield* play.expect(Locator.text("Household time zone saved.")).toExist();
      expect(fixture.writes).toEqual([{ timeZone: "Asia/Tokyo", version: 1 }]);
      trace.push({ action: "Send", state: { reviewed: fixture.writes[0]?.version } });

      if (process.env.FRIDGEDOOR_VERIFY_MODEL) {
        const result = yield* Effect.promise(() => conformHousehold("TimeZone", trace));
        expect(result.status, JSON.stringify(result)).toBe("conforms");
        expect(result.matched).toBe(trace.length);
      }

      fixture.set({ timeZone: "Europe/Paris", version: 3 });
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(zone).toHaveText("Europe/Paris");
      yield* play.expect(Locator.text("The household time zone changed.")).toBeAbsent();
      yield* pick(play, "Use device time zone");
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
      yield* pick(play, "Asia/Tokyo");
      fixture.set(null);
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play
        .expect(
          Locator.text("Couldn’t refresh the household time zone. Showing the last known setting."),
        )
        .toExist();
      yield* play.expect(zone).toHaveText("Asia/Tokyo");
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

it.effect(
  "keeps date-dependent consumers paused until a read, then holds the saved zone on failure",
  () =>
    Effect.gen(function* () {
      const fixture = timeZoneFixture(null);
      const changes = yield* Queue.unbounded<"changed">();
      const effective = HtmlLocator.role("status", { name: "Effective zone" });

      const configured =
        Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Tokyo"
          ? "America/New_York"
          : "Asia/Tokyo";

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TimeZoneExample, { observeZone: true });
        const trace: Observation[] = [{ state: { effective: "paused" } }];
        yield* play.expect(effective).toHaveText("paused");
        trace.push({ action: "ReadFailed", state: { effective: "paused" } });

        fixture.set({ timeZone: configured, version: 1 });
        yield* play.click(retry);
        yield* play.expect(effective).toHaveText(configured);
        trace.push(
          { action: "Save", params: ["A", 0] },
          { action: "Read", state: { effective: "A" } },
        );

        fixture.set(null);
        yield* Queue.offer(changes, "changed");
        yield* Effect.yieldNow;
        yield* TestHost.settle;
        yield* play.expect(retry).toExist();
        yield* play.expect(effective).toHaveText(configured);
        trace.push({ action: "ReadFailed", state: { effective: "A" } });

        if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
        const result = yield* Effect.promise(() => conformHousehold("TimeZone", trace));
        expect(result.status, JSON.stringify(result)).toBe("conforms");
        expect(result.matched).toBe(trace.length);

        const corrupted = [
          ...trace.slice(0, -1),
          { action: "ReadFailed", state: { effective: "device" } },
        ];

        const mismatch = yield* Effect.promise(() => conformHousehold("TimeZone", corrupted));
        expect(mismatch.status).toBe("mismatch");
        expect(mismatch.line).toBe(trace.length);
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
