import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { emptyGrid, foldGrid, gapGrid } from "./time-grid.cases.ts";
import {
  ReadTimeGridScrollTime,
  ScrollTimeGrid,
  TimeGridDef,
  TimeGridEvents,
  TimeGridMessage,
  TimeGridTargetRef,
  slotKey,
  timeGridBehavior,
} from "../../src/ui/time-grid-state.ts";

const TimeGridStory = TimeGridDef.make({ ...timeGridBehavior, view: (h) => h.div });

describe("TimeGrid update", () => {
  it.effect(
    "resolves a repeated slot to its earlier instant and a missing slot to the gap end",
    () =>
      Effect.gen(function* () {
        const fold = yield* Story.make(TimeGridStory, foldGrid);
        const gap = yield* Story.make(TimeGridStory, gapGrid);

        fold.send(TimeGridMessage.PressedSlot({ day: foldGrid.startDay, minutes: 90 })).emitted(
          TimeGridEvents.PressedSlot({
            day: foldGrid.startDay,
            minutes: 90,
            instant: "2026-11-01T08:30:00Z",
          }),
        );
        gap.send(TimeGridMessage.PressedSlot({ day: gapGrid.startDay, minutes: 150 })).emitted(
          TimeGridEvents.PressedSlot({
            day: gapGrid.startDay,
            minutes: 150,
            instant: "2026-03-08T10:00:00Z",
          }),
        );
      }),
  );

  it.effect("focuses the same slot in the next column and ignores moves beyond the edge", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(TimeGridStory, { ...emptyGrid, dayCount: 3, slotMinutes: 20 });
      const first = slotKey("2026-11-01", 580);
      const second = slotKey("2026-11-02", 580);

      s.send(TimeGridMessage.PressedKey({ key: first, move: "ArrowLeft" }))
        .send(TimeGridMessage.PressedKey({ key: first, move: "ArrowRight" }))
        .check(({ pending }) =>
          expect(pending.map(({ command }) => command.args)).toMatchObject([
            { ref: { key: TimeGridTargetRef.at(second).key } },
          ]),
        )
        .resolve(HtmlCommand.Focus, { found: true });
    }),
  );

  it.effect(
    "uses the fallback hour on mount and scrolls to a freshly read current time on demand",
    () =>
      Effect.gen(function* () {
        const s = yield* Story.make(TimeGridStory, { ...foldGrid, scrollToHour: 6.5 });
        const clockKey = JSON.stringify([foldGrid.zone, foldGrid.startDay, 1]);

        s.send(TimeGridMessage.Ticked({ clockKey, now: Date.parse("2026-11-12T18:00:00Z") }))
          .check(({ pending }) => expect(pending[0]?.command.args).toEqual({ minutes: 390 }))
          .resolve(ScrollTimeGrid, undefined)
          .send(TimeGridMessage.RequestedScrollToNow())
          .resolve(
            ReadTimeGridScrollTime,
            TimeGridMessage.ReadScrollTime({
              clockKey,
              now: Date.parse("2026-11-01T19:10:00Z"),
            }),
          )
          .check(({ pending }) => expect(pending[0]?.command.args).toEqual({ minutes: 670 }))
          .resolve(ScrollTimeGrid, undefined);
      }),
  );

  it.effect("opts into revealing today's column on mount and on demand", () =>
    Effect.gen(function* () {
      const props = { ...emptyGrid, dayCount: 3, scrollToCurrentDay: true };
      const s = yield* Story.make(TimeGridStory, props);
      const clockKey = JSON.stringify([props.zone, props.startDay, props.dayCount]);
      const tomorrow = Date.parse("2026-11-03T18:30:00Z");

      s.send(TimeGridMessage.Ticked({ clockKey, now: Date.parse("2026-11-02T18:15:00Z") }))
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toEqual({ minutes: 615, day: "2026-11-02" }),
        )
        .resolve(ScrollTimeGrid, undefined)
        .send(TimeGridMessage.Ticked({ clockKey, now: tomorrow }))
        .expectNone()
        .send(TimeGridMessage.RequestedScrollToNow())
        .resolve(
          ReadTimeGridScrollTime,
          TimeGridMessage.ReadScrollTime({ clockKey, now: tomorrow }),
        )
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toEqual({ minutes: 630, day: "2026-11-03" }),
        )
        .resolve(ScrollTimeGrid, undefined)
        .send(TimeGridMessage.RequestedScrollToNow())
        .resolve(
          ReadTimeGridScrollTime,
          TimeGridMessage.ReadScrollTime({ clockKey, now: Date.parse("2026-11-12T18:00:00Z") }),
        )
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual({ minutes: 420 }))
        .resolve(ScrollTimeGrid, undefined);
    }),
  );
});
