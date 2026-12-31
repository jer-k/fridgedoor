import { DateValue, Event, UtcValue, type Occurrence } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  Agenda,
  AgendaEvents,
  AgendaMember,
  type AgendaProps,
} from "../../src/components/agenda.ts";
import { Card } from "../../src/components/ui/card.ts";

const range = { from: "2026-10-18", to: "2026-10-20" };

const zone = "America/Los_Angeles";

type EventDetails = Pick<Event, "calendarId" | "uid" | "title" | "location">;

function allDay(from: string, to: string, details: EventDetails): Occurrence {
  const start = DateValue.make({ value: from });
  const end = DateValue.make({ value: to });

  return {
    id: details.uid,
    uid: details.uid,
    recurrenceId: start,
    start,
    end,
    overridden: false,
    event: Event.make({ ...details, start, end }),
  };
}

function timed(from: string, to: string, details: EventDetails): Occurrence {
  const start = UtcValue.make({ value: from });
  const end = UtcValue.make({ value: to });

  return {
    id: details.uid,
    uid: details.uid,
    recurrenceId: start,
    start,
    end,
    startInstant: from,
    endInstant: to,
    overridden: false,
    event: Event.make({ ...details, start, end }),
  };
}

const occurrences = [
  allDay("2026-10-18", "2026-10-19", {
    calendarId: "community",
    uid: "book-sale",
    title: "Library book sale",
    location: "  ",
  }),
  allDay("2026-10-17", "2026-10-20", {
    calendarId: "family",
    uid: "visitors",
    title: "Family visiting",
  }),
  timed("2026-10-18T16:30:00Z", "2026-10-18T18:00:00Z", {
    calendarId: "avery",
    uid: "pottery",
    title: "Pottery workshop",
    location: "  Community arts center  ",
  }),
  timed("2026-10-19T05:30:00Z", "2026-10-19T14:15:00Z", {
    calendarId: "avery",
    uid: "train",
    title: "Overnight train to the coast",
  }),
  timed("2026-10-19T17:00:00Z", "2026-10-19T18:15:00Z", {
    calendarId: "external",
    uid: "walk",
    title: "Walk along the waterfront",
  }),
];

const longOccurrences = occurrences.map((occurrence) =>
  occurrence.uid === "pottery"
    ? {
        ...occurrence,
        event: Event.make({
          ...occurrence.event,
          title: "Make hand-painted serving bowls for the neighborhood harvest supper",
          location: "Community arts center, second-floor ceramics studio by the courtyard",
        }),
      }
    : occurrence,
);

export const agendaProps: AgendaProps = {
  range,
  zone,
  locale: "en-US",
  now: "2026-10-18T16:42:00Z",
  occurrences,
  calendars: [
    { value: { id: "community", name: "Library", colour: "#9b6655" }, ownerId: "absent" },
    { value: { id: "family", name: "Family", colour: "invalid" }, ownerId: null },
    { value: { id: "avery", name: "Avery’s calendar", colour: "#5e8061" }, ownerId: "avery" },
  ],
  members: [{ id: "avery", name: "Avery Lane", colour: "#5e8061" }],
};

export const appAgendaExampleProps = Schema.Struct({
  schedule: Schema.Literals(["today", "two-days", "empty"]),
  density: Schema.optionalKey(Schema.Literal("wall")),
  renderOwner: Schema.optionalKey(Schema.Boolean),
  galleryTitle: Schema.optionalKey(Schema.String),
  layout: Schema.optionalKey(Schema.Literals(["standard", "embedded", "timetable"])),
  longContent: Schema.optionalKey(Schema.Boolean),
});

/** Consumer example. Keep selection in the parent and feed it back after either Agenda press. */
export const AppAgendaExample = Html.component({
  name: "AppAgendaExample",
  props: appAgendaExampleProps,
  model: Schema.Struct({ selection: Schema.NullOr(AgendaEvents) }),
  message: AgendaEvents,
  events: AgendaEvents,
}).make({
  init: () => ({ selection: null }),
  update: {
    PressedDay: ($, selection) => $.evolve({ selection }).emit(selection),
    PressedOccurrence: ($, selection) => $.evolve({ selection }).emit(selection),
  },
  view: (h, { selection }) => {
    const {
      schedule,
      density,
      renderOwner,
      galleryTitle,
      layout = "timetable",
      longContent,
    } = h.props;

    const embedded = layout === "embedded";

    const props = {
      ...agendaProps,
      labels: { agenda: galleryTitle ?? "Agenda" },
      range: schedule === "today" ? { from: range.from, to: "2026-10-19" } : range,
      occurrences:
        schedule === "empty"
          ? []
          : longContent === true
            ? longOccurrences
            : agendaProps.occurrences,
      ...(selection?._tag === "PressedDay" && { selectedDay: selection.day }),
      ...(selection?._tag === "PressedOccurrence" && { selectedOccurrence: selection }),
    };

    const agenda = Agenda(h, {
      layout,
      headingLevel: galleryTitle !== undefined || renderOwner === true || embedded ? 3 : 2,
      props,
      onEmit: (event) => event,
      ...(renderOwner === true && {
        renderOwner: embedded
          ? (member) => AgendaMember(h, member)
          : (owner) => h.strong.children(owner.name),
      }),
    });

    if (embedded) {
      return h.div
        .attr("data-density", density)
        .children(Card(h, { title: "On the calendar", children: [agenda] }));
    }

    return h.div
      .attr("data-density", density)
      .children(
        renderOwner &&
          galleryTitle === undefined &&
          h.h2
            .class("m-0 mb-3 font-serif text-subtitle font-heading text-ink")
            .children("Household plans"),
        agenda,
      );
  },
});

export const agendaExamples = {
  today: { props: { schedule: "today", layout: "timetable" } },
  "two-days": { props: { schedule: "two-days", layout: "timetable" } },
  wall: { props: { schedule: "two-days", layout: "timetable", density: "wall" } },
  "custom-owner": { props: { schedule: "today", layout: "timetable", renderOwner: true } },
  standard: { props: { schedule: "two-days", layout: "standard" } },
  embedded: { props: { schedule: "today", layout: "embedded", renderOwner: true } },
  long: { props: { schedule: "today", layout: "timetable", longContent: true, renderOwner: true } },
  empty: { props: { schedule: "empty", layout: "timetable" } },
} as const;

export const AppAgendaCases = Case.make(AppAgendaExample, agendaExamples);
