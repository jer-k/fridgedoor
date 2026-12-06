import type { Component } from "effect/ui";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Schema } from "effect";
import { date, event, utc } from "../../src/testing.ts";
import type { Occurrence } from "../../src/model.ts";
import { Agenda, AgendaProps } from "../../src/ui/agenda.ts";

const colors = ["#5f7dde", "#be5c75", "#218269", "#bf7931"];

function timed(id: string, title: string, startInstant: string, endInstant: string): Occurrence {
  const start = utc(startInstant);
  const end = utc(endInstant);

  return {
    id,
    uid: id,
    recurrenceId: start,
    start,
    end,
    startInstant,
    endInstant,
    overridden: false,
    event: event({ uid: id, title, start, end }),
  };
}

function allDay(id: string, title: string, from: string, to: string): Occurrence {
  const start = date(from);
  const end = date(to);

  return {
    id,
    uid: id,
    recurrenceId: start,
    start,
    end,
    overridden: false,
    event: event({ uid: id, title, start, end }),
  };
}

const volunteer = timed(
  "volunteer",
  "Library volunteer shift",
  "2026-11-01T18:00:00Z",
  "2026-11-01T20:00:00Z",
);

const park = timed("park", "Walk at the park", "2026-11-02T00:00:00Z", "2026-11-02T01:00:00Z");

/** An all-day birthday on November 1. */
export const birthday = allDay("birthday", "Maya’s birthday", "2026-11-01", "2026-11-02");

/** A three-day visit spanning the fall-back transition. */
export const visit = allDay("visit", "Grandparents visiting", "2026-10-31", "2026-11-03");

const drive = timed("drive", "Overnight train", "2026-11-02T05:00:00Z", "2026-11-02T15:00:00Z");

/** Agenda input for November 1–2 with the given occurrences, coloured in turn. */
export function exampleProps(...occurrences: Occurrence[]): AgendaProps {
  return {
    range: { from: "2026-11-01", to: "2026-11-03" },
    zone: "America/Los_Angeles",
    locale: "en-US",
    now: "2026-11-01T18:00:00Z",
    occurrences: occurrences.map((occurrence, index) => ({
      occurrence,
      colour: colors[index % colors.length] ?? "#5f7dde",
    })),
  };
}

/** Shared Agenda input for the multi-day workbench case and interaction tests. */
export const multiDay = exampleProps(visit, birthday, volunteer, drive);

/** A busy November 1 with overlapping appointments. */
export const dense = exampleProps(
  birthday,
  volunteer,
  timed("garden", "Community garden workday", "2026-11-01T18:30:00Z", "2026-11-01T20:30:00Z"),
  timed("music", "Music lesson", "2026-11-01T19:00:00Z", "2026-11-01T19:45:00Z"),
  timed("lunch", "Lunch with Jordan and Alex", "2026-11-01T20:00:00Z", "2026-11-01T21:30:00Z"),
  timed("groceries", "Pick up groceries", "2026-11-01T21:45:00Z", "2026-11-01T22:30:00Z"),
  park,
);

/** Agenda input covering both sides of the Los Angeles fall-back transition. */
export const dstDay = exampleProps(
  timed("first-hour", "First 1:30 AM", "2026-11-01T08:30:00Z", "2026-11-01T08:45:00Z"),
  timed("crosses-fold", "Fall-back walk", "2026-11-01T08:50:00Z", "2026-11-01T09:10:00Z"),
  timed("second-hour", "Second 1:30 AM", "2026-11-01T09:30:00Z", "2026-11-01T09:45:00Z"),
);

const ExampleMessage = UiSchema.TaggedEnum({
  PressedAgendaDay: { day: Schema.String },
  PressedAgendaOccurrence: { day: Schema.String, occurrenceId: Schema.String },
});

/** Example consumer markup shared by the workbench and headless Scene tests. */
export function AgendaMarkup<M>(
  h: Html.Tags<M>,
  agenda: Component.Headless.Parts<typeof Agenda>,
  density: "wall" | "standard" = "standard",
) {
  return agenda
    .root(h.section)
    .attr("data-density", density)
    .children(
      agenda.days.length === 0
        ? agenda.empty(h.p).children("No events in this range.")
        : agenda
            .list(h.ul)
            .children(
              agenda.days.map((day) =>
                day
                  .group(h.li.key(day.day))
                  .children(
                    day.heading(h.h2).children(day.button(h.button).children(day.label)),
                    day
                      .list(h.ul)
                      .children(
                        day.items.map((item) =>
                          item
                            .row(h.li.key(item.key))
                            .children(
                              item
                                .button(h.button)
                                .children(
                                  item.timePart(h.span).children(item.time),
                                  item.titlePart(h.span).children(item.title),
                                ),
                            ),
                        ),
                      ),
                  ),
              ),
            ),
    );
}

const AgendaExample = Html.component({
  name: "AgendaExample",
  props: Schema.Struct({ agenda: AgendaProps, density: Schema.Literals(["standard", "wall"]) }),
  model: Schema.Struct({ status: Schema.String }),
  message: ExampleMessage,
}).make({
  init: () => ({ status: "" }),
  update: {
    PressedAgendaDay: ($, { day }) => $.evolve({ status: day }),
    PressedAgendaOccurrence: ($, { occurrenceId, day }) => {
      const occurrence = $.props.agenda.occurrences.find(
        ({ occurrence }) => occurrence.id === occurrenceId,
      );

      return $.evolve({ status: `${occurrence?.occurrence.event.title ?? occurrenceId} · ${day}` });
    },
  },
  view: (h, model) =>
    h.main(
      Agenda(h, {
        props: h.props.agenda,
        onEmit: {
          PressedDay: ({ day }) => ExampleMessage.PressedAgendaDay({ day }),
          PressedOccurrence: ({ day, occurrenceId }) =>
            ExampleMessage.PressedAgendaOccurrence({ day, occurrenceId }),
        },
        view: (agenda) => AgendaMarkup(h, agenda, h.props.density),
      }),
      h.output.attr("role", "status").children(model.status),
    ),
});

/** Agenda states registered in the web workbench. */
export const AgendaCases = Case.make(AgendaExample, {
  empty: { props: { agenda: exampleProps(), density: "standard" } },
  "dense-day": { props: { agenda: dense, density: "standard" } },
  "multi-day": {
    props: {
      agenda: {
        ...multiDay,
        selectedDay: "2026-11-02",
        selectedOccurrence: {
          day: "2026-11-01",
          calendarId: birthday.event.calendarId,
          occurrenceId: birthday.id,
        },
      },
      density: "standard",
    },
  },
  "dst-day": { props: { agenda: dstDay, density: "standard" } },
  "all-day-only": { props: { agenda: exampleProps(visit, birthday), density: "standard" } },
  "wall-density": { props: { agenda: dense, density: "wall" } },
});
