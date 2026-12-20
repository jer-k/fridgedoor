import { DateValue, Event, UtcValue, type Occurrence } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Agenda, AgendaEvents, type AgendaProps } from "../../src/components/agenda.ts";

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

/** Synthetic expanded events with the same metadata fields used by a live consumer. */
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

/** Consumer example. Keep selection in the parent and feed it back after either Agenda press. */
export const AppAgendaExample = Html.component({
  name: "AppAgendaExample",
  props: Schema.Struct({
    schedule: Schema.Literals(["today", "two-days", "empty"]),
    density: Schema.optionalKey(Schema.Literal("wall")),
    renderOwner: Schema.optionalKey(Schema.Boolean),
  }),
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
    const { schedule, density, renderOwner } = h.props;

    const props = {
      ...agendaProps,
      range: schedule === "today" ? { from: range.from, to: "2026-10-19" } : range,
      occurrences: schedule === "empty" ? [] : agendaProps.occurrences,
      ...(selection?._tag === "PressedDay" && { selectedDay: selection.day }),
      ...(selection?._tag === "PressedOccurrence" && { selectedOccurrence: selection }),
    };

    return h.main.attr("data-density", density).children(
      renderOwner && h.h2("Household plans"),
      Agenda(h, {
        timetable: true,
        headingLevel: renderOwner ? 3 : 2,
        props,
        onEmit: (event) => event,
        ...(renderOwner && { renderOwner: (owner) => h.strong.children(owner.name) }),
      }),
    );
  },
});

export const AppAgendaCases = Case.make(AppAgendaExample, {
  today: { props: { schedule: "today" } },
  "two-days": { props: { schedule: "two-days" } },
  wall: { props: { schedule: "two-days", density: "wall" } },
  "custom-owner": { props: { schedule: "today", renderOwner: true } },
  empty: { props: { schedule: "empty" } },
} as const);
