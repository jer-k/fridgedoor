import { HtmlCommand } from "@effect/ui/html";
import { Story } from "@effect/ui/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { multiDay } from "./agenda.cases.ts";
import {
  AgendaDef,
  AgendaEvents,
  AgendaMessage,
  AgendaTargetRef,
  agendaBehavior,
} from "../../src/ui/agenda-state.ts";

const sunday = "2026-11-01";

const monday = "2026-11-02";

const day = JSON.stringify([sunday]);

const nextDay = JSON.stringify([monday]);

const visit = JSON.stringify([sunday, "test-calendar", "visit"]);

const last = JSON.stringify([monday, "test-calendar", "drive"]);

const AgendaStory = AgendaDef.make({ ...agendaBehavior, view: (h) => h.div });

describe("Agenda update", () => {
  it.effect("retains the tab stop on blur and ignores a blur from a different target", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(AgendaStory, multiDay);

      s.send(AgendaMessage.FocusedTarget({ key: day }))
        .send(AgendaMessage.FocusedTarget({ key: visit }))
        .send(AgendaMessage.BlurredTarget({ key: day }));
      expect(s.model).toEqual({ tabStop: visit, focused: visit });

      s.send(AgendaMessage.BlurredTarget({ key: visit }));
      expect(s.model).toEqual({ tabStop: visit, focused: null });
    }),
  );

  it.effect("moves between event buttons and day headings and clamps to the ends", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(AgendaStory, multiDay);

      s.send(AgendaMessage.PressedKey({ key: day, move: "ArrowUp" }))
        .send(AgendaMessage.PressedKey({ key: day, move: "ArrowDown" }))
        .check(({ pending }) =>
          expect(pending.map((entry) => entry.command.args)).toMatchObject([
            { ref: { key: AgendaTargetRef.at(visit).key } },
          ]),
        )
        .resolve(HtmlCommand.Focus, { found: true })
        .send(AgendaMessage.PressedKey({ key: visit, move: "ArrowRight" }))
        .check(({ pending }) =>
          expect(pending.map((entry) => entry.command.args)).toMatchObject([
            { ref: { key: AgendaTargetRef.at(nextDay).key } },
          ]),
        )
        .resolve(HtmlCommand.Focus, { found: true })
        .send(AgendaMessage.PressedKey({ key: nextDay, move: "End" }))
        .check(({ pending }) =>
          expect(pending.map((entry) => entry.command.args)).toMatchObject([
            { ref: { key: AgendaTargetRef.at(last).key } },
          ]),
        )
        .resolve(HtmlCommand.Focus, { found: true })
        .send(AgendaMessage.PressedKey({ key: last, move: "Home" }))
        .check(({ pending }) =>
          expect(pending.map((entry) => entry.command.args)).toMatchObject([
            { ref: { key: AgendaTargetRef.at(day).key } },
          ]),
        )
        .resolve(HtmlCommand.Focus, { found: true });
    }),
  );

  it.effect("reports presses with the displayed day and the calendar-scoped identity", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(AgendaStory, multiDay);
      const target = { day: monday, calendarId: "test-calendar", occurrenceId: "drive" };

      s.send(AgendaMessage.PressedDay({ day: sunday }))
        .emitted(AgendaEvents.PressedDay({ day: sunday }))
        .send(AgendaMessage.PressedOccurrence(target))
        .emitted(AgendaEvents.PressedOccurrence(target));
    }),
  );
});
