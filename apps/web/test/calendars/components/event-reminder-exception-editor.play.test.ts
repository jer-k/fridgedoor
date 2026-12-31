import { CalendarReadFailed } from "#calendars/queries/calendar-read-failed";
import { GetEventReminderException } from "#reminders/queries/get-event-reminder-exception";
import { expect, it } from "@effect/vitest";
import { Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  EventReminderExceptionEditorNoDeps,
  SaveException,
} from "#calendars/components/event-reminder-exception-editor";
import { HouseholdChanges } from "#household-changes/services/household-changes";

it.effect("keeps showing the last known exception while a failed refresh blocks changes", () =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<"ready" | "changed">();
    let reads = 0;
    let offline = false;

    const layer = Layer.mergeAll(
      TestHost.layer(),
      Layer.succeed(HouseholdChanges, Stream.fromQueue(changes)),
      SaveException.toLayer(() => Effect.die("Unexpected reminder exception write")),
      GetEventReminderException.toLayer(() =>
        Effect.suspend(() => {
          reads++;

          return offline
            ? Effect.fail(new CalendarReadFailed())
            : Effect.succeed({ allowed: true, version: null, eventVersion: "1" });
        }),
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(EventReminderExceptionEditorNoDeps, {
        params: { calendarId: "family", uid: "recital" },
        suspended: false,
        cancelled: false,
      });

      const control = HtmlLocator.role("switch", { name: "Show during quiet hours" });

      yield* play.expect(control).toBeChecked();
      offline = true;
      const before = reads;
      yield* Queue.offer(changes, "changed");
      yield* TestClock.adjust(1);
      yield* play.expect(Locator.text("Couldn’t load the reminder setting.")).toExist();
      expect(reads).toBeGreaterThan(before);
      yield* play.expect(control).toBeChecked();
      yield* play.expect(control).toBeDisabled();
    }).pipe(Effect.provide(layer));
  }),
);
