import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Clock, Effect, Schema, Stream } from "effect";
import { Subscription, UiSchema } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";

export const todayClockMessageFields = {
  ChangedVisibility: { visible: Schema.Boolean },
  SampledTodayClock: { now: UtcDateTime },
};

const TodayClockMessage = UiSchema.TaggedEnum(todayClockMessageFields);

const minuteMs = 60_000;

const clockTicks = Stream.unfold<number | null, typeof TodayClockMessage.Type, never, never>(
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
        TodayClockMessage.SampledTodayClock({ now: sample }),
        Math.floor(now / minuteMs),
      ] as const;
    }),
);

/** Store visibility in the component model, initially false until the host provides its value. */
export function todayClockSubscriptions(visible: boolean) {
  return [
    HtmlSubscription.onVisibility((visible) => TodayClockMessage.ChangedVisibility({ visible })),
    visible && Subscription.make("today-clock", clockTicks),
  ];
}
