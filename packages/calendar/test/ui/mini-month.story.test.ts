import { Story } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { busyMonth } from "./mini-month.cases.ts";
import {
  miniMonthBehavior,
  MiniMonthDef,
  MiniMonthEvents,
  MiniMonthMessage,
} from "../../src/ui/mini-month-state.ts";

const MiniMonthStory = MiniMonthDef.make({ ...miniMonthBehavior, view: (h) => h.div });

it.effect("forwards normalized day presses and controlled month requests", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MiniMonthStory, busyMonth);

    story
      .send(MiniMonthMessage.PressedDay({ day: "2026-11-05" }))
      .emitted(MiniMonthEvents.PressedDay({ day: "2026-11-05" }))
      .send(MiniMonthMessage.RequestedMonth({ month: "2026-12" }))
      .emitted(MiniMonthEvents.RequestedMonth({ month: "2026-12" }));
  }),
);
