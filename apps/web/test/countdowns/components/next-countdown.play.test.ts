import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListCountdowns } from "#countdowns/queries/list-countdowns";
import { ListMembers } from "#members/queries/list-members";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { it } from "@effect/vitest";
import type { Countdown } from "@fridgedoor/domain/countdowns";
import { Deferred, Effect, Layer, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import {
  RefreshToday,
  TodayDashboardNoDeps,
  WriteTodayChore,
} from "#today/components/today-dashboard";
import { emptyDepartures, emptyDinner, noWeather } from "../../today/components/today-fixtures.ts";

it.effect(
  "uses the current display date when countdowns arrive late, at midnight, and on wake",
  () =>
    Effect.gen(function* () {
      const list = yield* Deferred.make<ReadonlyArray<Countdown>>();
      const version = "e0417471-97e1-4307-8b66-9f9c8daa6ad3";
      const card = HtmlLocator.role("region", { name: "Countdown" });

      yield* TestClock.setTime(Date.parse("2032-11-06T06:59:59Z"));
      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TodayDashboardNoDeps, {
          locale: "en-US",
          timeZone: "America/Los_Angeles",
        });

        yield* play.expect(card).toBeAbsent();
        yield* TestClock.adjust("1 second");
        yield* Deferred.succeed(list, [
          { id: "past", name: "School fair", date: "2032-11-05", version },
          { id: "target", name: "Fall parade", date: "2032-11-08", version },
          { id: "tomorrow", name: "School play", date: "2032-11-09", version },
        ]);
        yield* play.expect(card).toHaveText(/Fall parade.*2 days/u);

        yield* TestHost.setVisible(false);
        yield* TestClock.setTime(Date.parse("2032-11-09T07:59:00Z"));
        yield* TestHost.setVisible(true);
        yield* play.expect(card).toHaveText(/Fall parade.*Today/u);

        yield* TestClock.adjust("1 minute");
        yield* play.expect(card).toHaveText(/School play.*Today/u);

        yield* TestHost.setVisible(false);
        yield* TestClock.setTime(Date.parse("2032-11-10T08:15:00Z"));
        yield* TestHost.setVisible(true);
        yield* play.expect(card).toBeAbsent();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            emptyDinner,
            ListCountdowns.toLayer(() => Deferred.await(list)),
            ListMembers.toLayer(() => Effect.succeed([])),
            ListCalendars.toLayer(() => Effect.succeed([])),
            ListEventOccurrences.toLayer(() => Effect.succeed([])),
            ListTaskOccurrences.toLayer(() => Effect.succeed([])),
            RefreshToday.layer,
            emptyDepartures,
            noWeather,
            WriteTodayChore.toLayer(() => Effect.die("Unexpected chore write")),
            Layer.succeed(HouseholdChanges, Stream.never),
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);
