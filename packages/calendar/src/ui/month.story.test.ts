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
} from "./month-state.ts";

const MonthGridStory = MonthGridDef.make({ ...monthGridBehavior, view: (h) => h.div });

it.effect("requests the next month with a clamped focus date and focuses it once shown", () =>
  Effect.gen(function* () {
    const props = { ...emptyMonth, month: "2026-10" };
    const story = yield* Story.make(MonthGridStory, props);

    story
      .send(MonthGridMessage.PressedKey({ day: "2026-10-31", move: "PageDown" }))
      .emitted(MonthGridEvents.RequestedMonth({ month: "2026-11", day: "2026-11-30" }));
    expect(story.model.pending).toBe("2026-11-30");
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
