import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Clock, Effect, Schema, Stream } from "effect";
import { Subscription, UiSchema } from "effect/ui";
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
