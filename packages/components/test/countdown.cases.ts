import { Clock, Effect, Schema } from "effect";
import { Command, UiSchema, type Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Countdown } from "../src/countdown.ts";

/** Consumer markup for the timer, optional progress and completion announcement. */
export function CountdownMarkup<M>(
  h: Html.Tags<M>,
  countdown: Component.Headless.Parts<typeof Countdown>,
) {
  return h.div.children(
    countdown
      .timer(h.p)
      .children(
        countdown.remainingSeconds === null ? "—" : `${countdown.remainingSeconds} s remaining`,
      ),
    countdown.progress?.(h.progress),
    countdown.announcer(h.p),
  );
}

const ExampleMessage = UiSchema.TaggedEnum({
  ClickedStart: {},
  ClickedClear: {},
  ReadStartTime: { now: Schema.Int, durationMs: Schema.Int },
});

const ReadStartTime = Command.make(
  "ReadCountdownStartTime",
  { args: { durationMs: Schema.Int } },
  ({ durationMs }) =>
    Effect.map(Clock.currentTimeMillis, (now) => ExampleMessage.ReadStartTime({ now, durationMs })),
);

const CountdownExample = Html.component({
  name: "CountdownExample",
  props: Schema.Struct({
    label: Schema.String,
    durationSeconds: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3600 })),
    showProgress: Schema.Boolean,
  }),
  model: Schema.Struct({
    run: Schema.Int,
    deadlineMs: Schema.NullOr(Schema.Int),
    durationMs: Schema.optional(Schema.Int),
  }),
  message: ExampleMessage,
}).make({
  init: () => ({ run: 0, deadlineMs: null }),
  update: {
    ClickedStart: ($) => $.run(ReadStartTime.make({ durationMs: $.props.durationSeconds * 1000 })),
    ReadStartTime: ($, { now, durationMs }) =>
      $.set({ run: $.model.run + 1, deadlineMs: now + durationMs, durationMs }),
    ClickedClear: ($) => $.evolve({ deadlineMs: null }),
  },
  view: (h, { run, deadlineMs, durationMs }) => {
    const { label, showProgress } = h.props;

    return h.section.attr("aria-label", label).children(
      h.h2(label),
      h.button
        .style({ minHeight: "44px" })
        .on("click", ExampleMessage.ClickedStart())
        .children("Start timer"),
      h.button
        .style({ minHeight: "44px" })
        .disabled(deadlineMs === null)
        .on("click", ExampleMessage.ClickedClear())
        .children("Clear timer"),
      Countdown(h, {
        key: String(run),
        props: {
          deadlineMs,
          durationMs: showProgress ? durationMs : undefined,
          label,
          completionText: `${label} finished.`,
        },
        view: (countdown) => CountdownMarkup(h, countdown),
      }),
    );
  },
});

export const CountdownCases = Case.make(CountdownExample, {
  kitchen: { props: { label: "Kitchen timer", durationSeconds: 60, showProgress: true } },
  stretch: { props: { label: "Stretch break", durationSeconds: 5, showProgress: false } },
});
