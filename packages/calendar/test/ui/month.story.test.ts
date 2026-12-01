import { HtmlCommand } from "@effect/ui/html";
import { Story } from "@effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { emptyMonth } from "./month.cases.ts";
import {
  MonthDayRef,
  monthGridBehavior,
  MonthGridDef,
  MonthGridEvents,
  MonthGridMessage,
} from "../../src/ui/month-state.ts";

const MonthGridStory = MonthGridDef.make({ ...monthGridBehavior, view: (h) => h.div });

it.effect("requests the next month with a clamped focus date and focuses it once shown", () =>
  Effect.gen(function* () {
    const props = { ...emptyMonth, month: "2026-10" };
    const story = yield* Story.make(MonthGridStory, props);

    story
      .send(MonthGridMessage.PressedKey({ day: "2026-10-31", move: "PageDown" }))
      .emitted(MonthGridEvents.RequestedMonth({ month: "2026-11", day: "2026-11-30" }));
    expect(story.model.pending).toEqual({ day: "2026-11-30", fromMonth: "2026-10" });
    story
      .props({ ...props, month: "2026-11" })
      .send(MonthGridMessage.SyncedMonth())
      .check(({ pending }) =>
        expect(pending.map(({ command }) => command.args)).toMatchObject([
          { ref: { key: MonthDayRef.at("2026-11-30").key } },
        ]),
      )
      .resolve(HtmlCommand.Focus, { found: true });
    expect(story.model.tabStop).toBe("2026-11-30");
  }),
);

it.effect("retains the roving stop and emits distinct action payloads", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MonthGridStory, emptyMonth);
    const day = "2026-11-01";
    const target = { day, occurrenceId: "event", calendarId: "home" };

    story
      .send(MonthGridMessage.FocusedDay({ day }))
      .send(MonthGridMessage.PressedDay({ day }))
      .emitted(MonthGridEvents.PressedDay({ day }))
      .send(MonthGridMessage.PressedOccurrence(target))
      .emitted(MonthGridEvents.PressedOccurrence(target))
      .send(MonthGridMessage.PressedOverflow({ day }))
      .emitted(MonthGridEvents.PressedOverflow({ day }));
    expect(story.model.tabStop).toBe(day);
  }),
);

it.effect("clamps keyboard navigation at both ends of the display range", () =>
  Effect.gen(function* () {
    const first = yield* Story.make(MonthGridStory, { ...emptyMonth, month: "0001-01" });

    const last = yield* Story.make(MonthGridStory, { ...emptyMonth, month: "9998-12" });

    first
      .send(MonthGridMessage.PressedKey({ day: "0001-01-15", move: "PageUp" }))
      .check(({ pending }) =>
        expect(pending.map(({ command }) => command.args)).toMatchObject([
          { ref: { key: MonthDayRef.at("0001-01-01").key } },
        ]),
      )
      .resolve(HtmlCommand.Focus, { found: true });
    last
      .send(MonthGridMessage.PressedKey({ day: "9998-12-15", move: "PageDown" }))
      .check(({ pending }) =>
        expect(pending.map(({ command }) => command.args)).toMatchObject([
          { ref: { key: MonthDayRef.at("9998-12-31").key } },
        ]),
      )
      .resolve(HtmlCommand.Focus, { found: true });
    first.send(MonthGridMessage.PressedKey({ day: "0001-01-01", move: "ArrowLeft" }));
    last.send(MonthGridMessage.PressedKey({ day: "9998-12-31", move: "ArrowRight" }));

    expect(first.model.pending).toBeNull();
    expect(last.model.pending).toBeNull();
  }),
);
