import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "#components/ui/button";
import { FinishedTimerCount, WallNightClock } from "../../src/components/wall-night-clock.ts";

const Message = UiSchema.TaggedEnum({ WokeDisplay: {}, ClickedShowClock: {} });

export const NightClockExample = Html.component({
  name: "NightClockExample",
  props: Schema.Struct({ finished: Schema.Int }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: {
    WokeDisplay: () => true,
    ClickedShowClock: () => false,
  },
  view: (h, awake) =>
    h.div.class("grid min-h-[21rem] min-w-0 transform-gpu place-items-center").children(
      awake
        ? Button(h, { label: "Show clock", onPress: Message.ClickedShowClock() })
        : WallNightClock(h, {
            timers: FinishedTimerCount(h, h.props.finished),
            wake: h.button.on("click", Message.WokeDisplay()),
          }),
    ),
});

export const NightClockCases = Case.make(NightClockExample, {
  clock: { props: { finished: 0 } },
  one: { props: { finished: 1 } },
  several: { props: { finished: 3 } },
});
