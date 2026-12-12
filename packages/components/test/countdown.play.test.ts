import { expect, it } from "@effect/vitest";
import { Clock, Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { Countdown, CountdownEvents, CountdownProps } from "../src/countdown.ts";
import { CountdownCases, CountdownMarkup } from "./countdown.cases.ts";

const CountdownHost = Html.component({
  name: "CountdownHost",
  props: Schema.Struct({ ...CountdownProps.fields, hidden: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: CountdownEvents,
  events: CountdownEvents,
}).make({
  init: () => ({}),
  update: ($, event) => $.emit(event),
  view: (h) =>
    h.div.children(
      h.props.hidden
        ? undefined
        : Countdown(h, {
            props: h.props,
            onEmit: { Completed: CountdownEvents.Completed },
            view: (countdown) => CountdownMarkup(h, countdown),
          }),
    ),
});

const props: CountdownProps = {
  deadlineMs: 2500,
  durationMs: 2000,
  label: "Kitchen timer",
  completionText: "Kitchen timer finished.",
};

const timer = HtmlLocator.role("timer", { name: props.label });

const status = HtmlLocator.role("status");

const progress = HtmlLocator.role("progressbar", { name: props.label });

const pendingSleeps = TestClock.testClockWith((clock) =>
  Effect.sync(() => clock.stateUnsafe().sleeps.length),
);

it.layer(TestHost.layer())("Countdown clock", (it) => {
  it.effect("aligns rounded seconds with the deadline and only announces completion", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      const play = yield* HtmlPlay.make(CountdownHost, props);
      yield* play.expect(timer).toHaveText("3 s remaining");
      yield* play.expect(timer).toHaveAttribute("aria-live", "off");
      yield* play.expect(status).toHaveAttribute("aria-live", "polite");
      yield* play.expect(status).toHaveText("");
      yield* play.expect(progress).toHaveAttribute("value", "0");
      expect(yield* pendingSleeps).toBe(1);

      yield* TestClock.adjust(499);
      yield* play.expect(timer).toHaveText("3 s remaining");
      yield* TestClock.adjust(1);
      yield* play.expect(timer).toHaveText("2 s remaining");
      yield* TestClock.adjust(1000);
      yield* play.expect(timer).toHaveText("1 s remaining");
      yield* play.expect(progress).toHaveAttribute("value", "0.5");
      yield* TestClock.adjust(999);
      yield* play.expect(status).toHaveText("");
      expect(play.root.emitted).toEqual([]);

      yield* TestClock.adjust(1);
      yield* play.expect(timer).toHaveText("0 s remaining");
      yield* play.expect(progress).toHaveAttribute("max", "1");
      yield* play.expect(progress).toHaveAttribute("value", "1");
      yield* play.expect(status).toHaveText("Kitchen timer finished.");
      expect(yield* pendingSleeps).toBe(0);

      play.root.setProps({ ...props, durationMs: 3000 });
      yield* TestClock.adjust(5000);
      yield* play.expect(status).toHaveText("Kitchen timer finished.");
      expect(play.root.emitted).toEqual([CountdownEvents.Completed({ deadlineMs: 2500 })]);
      expect(yield* pendingSleeps).toBe(0);
    }),
  );

  it.effect("tracks the latest deadline and cancels pending work when idle or removed", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      const idle = { label: props.label, deadlineMs: null };
      const play = yield* HtmlPlay.make(CountdownHost, idle);
      yield* play.expect(timer).toHaveText("—");
      yield* play.expect(progress).toHaveCount(0);
      expect(yield* pendingSleeps).toBe(0);

      play.root.setProps({ ...idle, deadlineMs: 2000 });
      yield* play.expect(timer).toHaveText("2 s remaining");
      yield* play.expect(progress).toHaveCount(0);
      play.root.setProps({ ...idle, deadlineMs: 5000 });
      yield* play.expect(timer).toHaveText("5 s remaining");
      expect(yield* pendingSleeps).toBe(1);

      yield* TestClock.adjust(2000);
      yield* play.expect(timer).toHaveText("3 s remaining");
      expect(play.root.emitted).toEqual([]);

      play.root.setProps(idle);
      yield* play.expect(timer).toHaveText("—");
      expect(yield* pendingSleeps).toBe(0);

      play.root.setProps({ ...idle, deadlineMs: 4000 });
      yield* play.expect(timer).toHaveText("2 s remaining");
      expect(yield* pendingSleeps).toBe(1);
      play.root.setProps({ ...idle, deadlineMs: 4000, hidden: true });
      yield* play.expect(timer).toHaveCount(0);
      expect(yield* pendingSleeps).toBe(0);

      yield* TestClock.adjust(5000);
      expect(play.root.emitted).toEqual([]);
      play.root.setProps({ ...idle, deadlineMs: 5000 });
      yield* play.expect(timer).toHaveText("0 s remaining");
      yield* play.expect(status).toHaveText("");
      expect(play.root.emitted).toEqual([CountdownEvents.Completed({ deadlineMs: 5000 })]);
      expect(yield* pendingSleeps).toBe(0);
    }),
  );

  it.effect("catches up from the current clock when a wake is late", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      const clock = yield* Clock.Clock;
      let skippedMs = 0;

      const play = yield* HtmlPlay.make(CountdownHost, props).pipe(
        Effect.provideService(Clock.Clock, {
          ...clock,
          currentTimeMillis: Effect.map(clock.currentTimeMillis, (now) => now + skippedMs),
        }),
      );

      yield* play.expect(timer).toHaveText("3 s remaining");
      skippedMs = 3000;
      yield* TestClock.adjust(500);
      yield* play.expect(timer).toHaveText("0 s remaining");
      expect(play.root.emitted).toEqual([CountdownEvents.Completed({ deadlineMs: 2500 })]);
      expect(yield* pendingSleeps).toBe(0);
    }),
  );

  it.effect("starts and clears a timer through the workbench case controls", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      const play = yield* HtmlPlay.fromCase(CountdownCases.kitchen);
      yield* play.click(HtmlLocator.role("button", { name: "Start timer" }));
      yield* play.expect(timer).toHaveText("60 s remaining");
      yield* play.expect(progress).toHaveAttribute("value", "0");

      yield* play.click(HtmlLocator.role("button", { name: "Clear timer" }));
      yield* play.expect(timer).toHaveText("—");
      yield* play.expect(progress).toHaveCount(0);
      expect(yield* pendingSleeps).toBe(0);
    }),
  );
});
