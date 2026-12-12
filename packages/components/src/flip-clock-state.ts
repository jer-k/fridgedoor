import { Clock, Effect, Schema, Stream } from "effect";
import { type Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

/** Display options for a wall clock. Omit locale and time zone to use the browser defaults. */
export const FlipClockProps = Schema.Struct({
  label: Schema.optional(Schema.String),
  locale: Schema.optional(Schema.String),
  timeZone: Schema.optional(Schema.String),
  hour12: Schema.optional(Schema.Boolean),
  showSeconds: Schema.optional(Schema.Boolean),
});

/** Display options for a wall clock. Omit locale and time zone to use the browser defaults. */
export type FlipClockProps = typeof FlipClockProps.Type;

const Timestamp = Schema.NullOr(Schema.Finite);

const Model = Schema.Struct({
  visible: Schema.Boolean,
  reducedMotion: Schema.Boolean,
  now: Timestamp,
  previous: Timestamp,
  format: Schema.String,
});

/** Visibility, motion preference, and samples from the wall clock. */
export const FlipClockMessage = UiSchema.TaggedEnum({
  ChangedVisibility: { visible: Schema.Boolean },
  ChangedMotionPreference: { reducedMotion: Schema.Boolean },
  SampledTime: { now: Schema.Finite, previous: Timestamp },
});

/** Identifies the display options associated with a sample for digit transitions. */
export const formatKey = ({ locale, timeZone, hour12, showSeconds }: FlipClockProps) =>
  JSON.stringify([locale, timeZone, hour12, showSeconds]);

function clockTicks(interval: number) {
  const bucket = (now: number) => Math.floor(now / interval);

  return Stream.unfold<number | null, typeof FlipClockMessage.Type, never, never>(
    null,
    (previous) =>
      Effect.gen(function* () {
        let now = yield* Clock.currentTimeMillis;
        const previousBucket = previous === null ? null : bucket(previous);

        if (bucket(now) === previousBucket) {
          yield* Effect.sleep((previousBucket + 1) * interval - now);
          now = yield* Clock.currentTimeMillis;
        }

        const adjacent = previousBucket !== null && bucket(now) === previousBucket + 1;

        return [
          FlipClockMessage.SampledTime({ now, previous: adjacent ? previous : null }),
          now,
        ] as const;
      }),
  );
}

/** The FlipClock component definition shared by the view and its behavior. */
export const FlipClockDef = Html.component({
  name: "FlipClock",
  props: FlipClockProps,
  model: Model,
  message: FlipClockMessage,
  restore: false,
});

type ClockUpdate = Component.Update<
  typeof Model.Type,
  typeof FlipClockMessage.Type,
  never,
  FlipClockProps
>;

const updateClock: ($: ClockUpdate, message: typeof FlipClockMessage.Type) => typeof Model.Type =
  FlipClockDef.update({
    ChangedVisibility: ({ model }, { visible }) => ({ ...model, visible, previous: null }),
    ChangedMotionPreference: ({ model }, { reducedMotion }) => ({
      ...model,
      reducedMotion,
      previous: null,
    }),
    SampledTime: ({ model, props }, { now, previous }) => ({
      ...model,
      now,
      previous,
      format: formatKey(props),
    }),
  });

/** Samples the clock while visible, tracks motion preference, and retains adjacent readings. */
export const flipClockBehavior = {
  init: FlipClockDef.init(() => ({
    visible: false,
    reducedMotion: false,
    now: null,
    previous: null,
    format: "",
  })),
  update: updateClock,
  subscriptions: FlipClockDef.subscriptions<
    Subscription.Subscription<typeof FlipClockMessage.Type>
  >(({ model, props }) => [
    HtmlSubscription.onVisibility((visible) => FlipClockMessage.ChangedVisibility({ visible })),
    HtmlSubscription.onMediaQuery("(prefers-reduced-motion: reduce)", (reducedMotion) =>
      FlipClockMessage.ChangedMotionPreference({ reducedMotion }),
    ),
    model.visible && Subscription.make("clock", props.showSeconds ? 1_000 : 60_000, clockTicks),
  ]),
};
