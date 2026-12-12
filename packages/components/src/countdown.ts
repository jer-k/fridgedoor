import { Clock, Effect, Option, Schema, Stream } from "effect";
import { Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

/** An absolute epoch-millisecond deadline, optional total duration and accessible copy. */
export const CountdownProps = Schema.Struct({
  deadlineMs: Schema.NullOr(Schema.Int),
  durationMs: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  label: Schema.String,
  completionText: Schema.optional(Schema.String),
});

/** The consumer-controlled inputs to Countdown. A null deadline leaves it idle. */
export type CountdownProps = typeof CountdownProps.Type;

/** Reports the first clock sample at or after the current deadline. */
export const CountdownEvents = UiSchema.TaggedEnum({
  Completed: { deadlineMs: Schema.Int },
});

const Sample = Schema.Struct({ deadlineMs: Schema.Int, now: Schema.Int });

const CountdownMessage = UiSchema.TaggedEnum({ SampledClock: Sample.fields });

const second = 1000;

const sampleClock = (deadlineMs: number) =>
  Stream.paginate(0, (delay) =>
    Effect.gen(function* () {
      if (delay > 0) yield* Effect.sleep(delay);

      const now = yield* Clock.currentTimeMillis;
      const remainingMs = deadlineMs - now;

      const nextDelay =
        remainingMs > 0 ? Option.some(remainingMs % second || second) : Option.none();

      return [[CountdownMessage.SampledClock({ deadlineMs, now })], nextDelay] as const;
    }),
  );

/** Headless deadline timer with clock-driven parts and one completion event for the current run. */
export const CountdownNoDeps = Html.component({
  name: "Countdown",
  props: CountdownProps,
  model: Schema.Struct({ sample: Schema.NullOr(Sample) }),
  message: CountdownMessage,
  events: CountdownEvents,
  restore: false,
}).make({
  init: () => ({ sample: null }),
  subscriptions: ({ model: { sample }, props: { deadlineMs } }) => {
    if (deadlineMs === null || (sample?.deadlineMs === deadlineMs && sample.now >= deadlineMs)) {
      return [];
    }

    return [Subscription.make("CountdownClock", deadlineMs, sampleClock)];
  },
  update: {
    SampledClock: ($, { deadlineMs, now }) => {
      if (deadlineMs !== $.props.deadlineMs) return $.model;

      const previous = $.model.sample;

      if (previous?.deadlineMs === deadlineMs && previous.now >= deadlineMs) return $.model;

      const next = $.evolve({ sample: { deadlineMs, now } });

      return now >= deadlineMs ? next.emit(CountdownEvents.Completed({ deadlineMs })) : next;
    },
  },
  parts: (p, { sample }) => {
    const { deadlineMs, durationMs, label, completionText } = p.props;

    const remainingMs =
      sample !== null && sample.deadlineMs === deadlineMs
        ? Math.max(0, deadlineMs - sample.now)
        : null;

    const remainingSeconds = remainingMs === null ? null : Math.ceil(remainingMs / second);
    const completed = remainingMs === 0;

    const elapsedFraction =
      durationMs === undefined || remainingMs === null
        ? null
        : Math.max(0, (durationMs - remainingMs) / durationMs);

    return {
      remainingMs,
      remainingSeconds,
      completed,
      elapsedFraction,
      timer: p.part(["div", "p", "span"], (b) =>
        b.attrs({ "data-part": "timer", role: "timer", "aria-label": label, "aria-live": "off" }),
      ),
      progress:
        elapsedFraction === null
          ? undefined
          : p.part("progress", (b) =>
              b.attrs({
                "data-part": "progress",
                "aria-label": label,
                max: "1",
                value: String(elapsedFraction),
              }),
            ),
      announcer: p.part(["div", "p", "span"], (b) =>
        b
          .attrs({
            "data-part": "announcer",
            role: "status",
            "aria-live": "polite",
            "aria-atomic": "true",
          })
          .forward((node) => node.children(completed ? completionText : undefined)),
      ),
    };
  },
});

/** Countdown with no application Layers required. */
export const Countdown = CountdownNoDeps;
