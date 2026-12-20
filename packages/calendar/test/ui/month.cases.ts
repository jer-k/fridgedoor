import type { Component } from "effect/ui";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Result, Schema } from "effect";
import { date, event, utc } from "../../src/testing.ts";
import { expandDates } from "../../src/recurrence.ts";
import { dstDay } from "./agenda.cases.ts";
import { MonthGrid, MonthGridProps } from "../../src/ui/month.ts";

function allDay(id: string, title: string, from: string, to: string, colour: string) {
  const start = date(from);
  const end = date(to);

  return {
    colour,
    occurrence: {
      id,
      uid: id,
      recurrenceId: start,
      start,
      end,
      overridden: false,
      event: event({ uid: id, title, start, end }),
    },
  };
}

function timed(
  id: string,
  title: string,
  startInstant: string,
  endInstant: string,
  colour: string,
) {
  const start = utc(startInstant);
  const end = utc(endInstant);

  return {
    colour,
    occurrence: {
      id,
      uid: id,
      recurrenceId: start,
      start,
      end,
      startInstant,
      endInstant,
      overridden: false,
      event: event({ uid: id, title, start, end }),
    },
  };
}

/** Empty month used as a baseline for workbench interaction tests. */
export const emptyMonth: MonthGridProps = {
  month: "2026-11",
  zone: "America/Los_Angeles",
  locale: "en-US",
  now: "2026-11-01T18:00:00Z",
  weekStartsOn: 0,
  occurrences: [],
};

/** Calendar fixtures spanning several weeks and two months. */
export const householdMonth: MonthGridProps = {
  ...emptyMonth,
  selectedDay: "2026-11-19",
  now: "2026-11-18T18:00:00Z",
  occurrences: [
    allDay("road-trip", "Coastal road trip", "2026-11-06", "2026-11-10", "#4676ba"),
    allDay("camp", "Maya’s art camp", "2026-11-02", "2026-11-06", "#9656ad"),
    allDay("grandparents", "Grandparents visiting", "2026-11-19", "2026-11-24", "#aa5c38"),
    allDay("december", "Winter break", "2026-11-28", "2026-12-03", "#348363"),
    timed("market", "Farmers market", "2026-11-01T18:00:00Z", "2026-11-01T20:00:00Z", "#348363"),
    timed("bake", "Bake sale", "2026-11-13T23:00:00Z", "2026-11-14T01:00:00Z", "#aa5c38"),
    timed("swim", "Swim practice", "2026-11-17T23:00:00Z", "2026-11-18T00:00:00Z", "#4676ba"),
    timed(
      "potluck",
      "Neighborhood potluck",
      "2026-11-25T19:00:00Z",
      "2026-11-25T23:00:00Z",
      "#9656ad",
    ),
  ],
};

/** Calendar with four appointments on the same date, two hidden by default. */
export const denseMonth: MonthGridProps = {
  ...emptyMonth,
  maxVisible: 2,
  occurrences: [
    allDay("birthday", "Maya’s birthday", "2026-11-01", "2026-11-02", "#ab5267"),
    ...dstDay.occurrences,
  ],
};

/** A daily reading challenge, a true span, and separate appointments on the busiest date. */
export const decemberMonth: MonthGridProps = {
  ...emptyMonth,
  month: "2026-12",
  now: "2026-12-18T18:00:00Z",
  occurrences: [
    ...Result.getOrThrow(
      expandDates(
        event({
          uid: "reading-challenge",
          title: "Reading challenge",
          start: date("2026-12-18"),
          duration: "P1D",
          rrule: { freq: "DAILY", count: 14 },
        }),
        [],
        { from: "2026-12-01", to: "2027-01-03", timeZone: emptyMonth.zone },
      ),
    ).map((occurrence) => ({ occurrence, colour: "#ba5c46" })),
    allDay("family-trip", "Family trip", "2026-12-17", "2026-12-22", "#348363"),
    allDay("reading-at-library", "Reading challenge", "2026-12-18", "2026-12-19", "#ba5c46"),
    timed("walk", "Morning walk", "2026-12-18T15:30:00Z", "2026-12-18T16:00:00Z", "#348363"),
    timed("piano", "Piano practice", "2026-12-19T00:00:00Z", "2026-12-19T00:30:00Z", "#ba5c46"),
    timed("dinner", "Family dinner", "2026-12-19T02:30:00Z", "2026-12-19T03:15:00Z", "#9656ad"),
  ],
};

/** Month containing a timed event over Samoa's skipped date. */
export const apiaMonth: MonthGridProps = {
  ...emptyMonth,
  month: "2011-12",
  zone: "Pacific/Apia",
  now: "2011-12-30T12:00:00Z",
  occurrences: [
    timed(
      "apia",
      "Across the date line",
      "2011-12-30T09:00:00Z",
      "2011-12-30T11:00:00Z",
      "#4676ba",
    ),
  ],
};

/** Example consumer markup used in workbench cases and headless tests. */
export function MonthMarkup<M>(
  h: Html.Tags<M>,
  monthGrid: Component.Headless.Parts<typeof MonthGrid>,
  density?: "standard" | "wall",
) {
  return monthGrid
    .root(h.div)
    .attr("data-density", density)
    .children(
      monthGrid.header(h.div).children(
        monthGrid.weekNumberHeader?.(h.div).children(monthGrid.weekLabel),
        monthGrid.weekdays.map(({ weekdayHeader, label }) =>
          weekdayHeader(h.div.key(label)).children(label),
        ),
      ),
      monthGrid.weeks.map(({ key, weekNumber, weekRow, days }) =>
        weekRow(h.div.key(key)).children(
          weekNumber?.part(h.div).children(weekNumber.label),
          days.map(({ day, label, dayCell, dayNumber, events, overflow }) =>
            dayCell(h.div.key(day)).children(
              dayNumber(h.button).children(label),
              events.map((item) => item.event(h.button.key(item.key)).children(item.title)),
              overflow?.trigger(h.button).children(overflow.label),
            ),
          ),
        ),
      ),
    );
}

const ExampleMessage = UiSchema.TaggedEnum({
  PressedDay: { day: Schema.String },
  PressedOccurrence: { day: Schema.String, occurrenceId: Schema.String },
  PressedOverflow: { day: Schema.String },
  RequestedMonth: { month: Schema.String, day: Schema.String },
});

const MonthExample = Html.component({
  name: "MonthExample",
  props: Schema.Struct({
    calendar: MonthGridProps,
    density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
  }),
  model: Schema.Struct({
    month: Schema.String,
    selectedDay: Schema.NullOr(Schema.String),
    status: Schema.String,
  }),
  message: ExampleMessage,
}).make({
  init: ({ props }) => ({
    month: props.calendar.month,
    selectedDay: props.calendar.selectedDay ?? null,
    status: "",
  }),
  update: {
    PressedDay: ($, { day }) => $.evolve({ selectedDay: day, status: day }),
    PressedOccurrence: ($, { day, occurrenceId }) =>
      $.evolve({ status: `${occurrenceId} · ${day}` }),
    PressedOverflow: ($, { day }) => $.evolve({ status: `More events · ${day}` }),
    RequestedMonth: ($, { month }) => $.evolve({ month }),
  },
  view: (h, model) => {
    const props = { ...h.props.calendar, month: model.month };

    if (model.selectedDay !== null) props.selectedDay = model.selectedDay;

    return h.main(
      MonthGrid(h, {
        props,
        onEmit: {
          PressedDay: ExampleMessage.PressedDay,
          PressedOccurrence: ExampleMessage.PressedOccurrence,
          PressedOverflow: ExampleMessage.PressedOverflow,
          RequestedMonth: ExampleMessage.RequestedMonth,
        },
        view: (monthGrid) => MonthMarkup(h, monthGrid, h.props.density),
      }),
      h.output.attr("role", "status").children(model.status),
    );
  },
});

const { weekStartsOn: _weekStartsOn, ...localeMonth } = householdMonth;

/** Month grid fixtures for visual and interaction tests. */
export const MonthCases = Case.make(MonthExample, {
  empty: { props: { calendar: emptyMonth } },
  "dense-overflow": { props: { calendar: denseMonth } },
  "multi-day": { props: { calendar: householdMonth } },
  "outside-month": {
    props: { calendar: { ...emptyMonth, month: "2026-10", selectedDay: "2026-11-01" } },
  },
  "dst-transition": {
    props: { calendar: { ...emptyMonth, occurrences: dstDay.occurrences, maxVisible: 3 } },
  },
  "skipped-date": { props: { calendar: apiaMonth } },
  "monday-first": {
    props: { calendar: { ...localeMonth, locale: "en-GB", showWeekNumbers: true } },
  },
  "wall-density": { props: { calendar: householdMonth, density: "wall" } },
});
