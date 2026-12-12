import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Clock, Effect, Queue, Schema, Stream } from "effect";
import { Query, Subscription, UiSchema } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";

export const calendarClockMessageFields = {
  ChangedVisibility: { visible: Schema.Boolean },
  SampledCalendarClock: { now: UtcDateTime },
};

const CalendarClockMessage = UiSchema.TaggedEnum(calendarClockMessageFields);

const minuteMs = 60_000;

const clockTicks = Stream.unfold<number | null, typeof CalendarClockMessage.Type, never, never>(
  null,
  (previousMinute) =>
    Effect.gen(function* () {
      let now = yield* Clock.currentTimeMillis;

      if (Math.floor(now / minuteMs) === previousMinute) {
        yield* Effect.sleep((previousMinute + 1) * minuteMs - now);
        now = yield* Clock.currentTimeMillis;
      }

      const sample = Temporal.Instant.fromEpochMilliseconds(now).toString({
        smallestUnit: "second",
      });

      return [
        CalendarClockMessage.SampledCalendarClock({ now: sample }),
        Math.floor(now / minuteMs),
      ] as const;
    }),
);

/** Store visibility in the component model, initially false until the host provides its value. */
export function calendarClockSubscriptions(visible: boolean) {
  return [
    HtmlSubscription.onVisibility((visible) => CalendarClockMessage.ChangedVisibility({ visible })),
    visible && Subscription.make("calendar-clock", clockTicks),
  ];
}

const visibilityChanges = Stream.unwrap(
  Effect.map(Query.Visibility, (signal) =>
    Stream.callback<boolean>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          Queue.offerUnsafe(queue, signal.get());

          return signal.subscribe((visible) => Queue.offerUnsafe(queue, visible));
        }),
        (unsubscribe) => Effect.sync(unsubscribe),
      ),
    ),
  ),
);

/** Report a fresh clock sample on wake so Calendar adopts the new day and resumes live updates together. */
export const visibleCalendarClock = Subscription.make(
  "calendar-clock",
  visibilityChanges.pipe(
    Stream.switchMap((visible) =>
      visible ? clockTicks : Stream.succeed(CalendarClockMessage.ChangedVisibility({ visible })),
    ),
  ),
);
