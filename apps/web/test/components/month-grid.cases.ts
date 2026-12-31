import { DateValue, Event, UtcValue } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  MonthGrid,
  MonthGridEvents,
  MonthGridProps,
  renderMonthGrid,
} from "../../src/components/month-grid.ts";

function allDay(id: string, title: string, from: string, to: string, colour: string) {
  const start = DateValue.make({ value: from });
  const end = DateValue.make({ value: to });

  return {
    colour,
    occurrence: {
      id,
      uid: id,
      recurrenceId: start,
      start,
      end,
      overridden: false,
      event: Event.make({ calendarId: "family", uid: id, title, start, end }),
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
  const start = UtcValue.make({ value: startInstant });
  const end = UtcValue.make({ value: endInstant });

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
      event: Event.make({ calendarId: "family", uid: id, title, start, end }),
    },
  };
}

const empty: MonthGridProps = {
  month: "2026-04",
  now: "2026-04-08T16:00:00Z",
  zone: "America/Los_Angeles",
  locale: "en-US",
  occurrences: [],
};

const appointments: MonthGridProps = {
  ...empty,
  selectedDay: "2026-04-08",
  occurrences: [
    allDay("library", "Library return", "2026-04-08", "2026-04-09", "#96723e"),
    timed("swim", "Swim practice", "2026-04-08T19:00:00Z", "2026-04-08T20:00:00Z", "#577cac"),
  ],
};

const family: MonthGridProps = {
  ...appointments,
  occurrences: [
    allDay("trip", "Coastal road trip", "2026-04-03", "2026-04-08", "#4f7f68"),
    ...appointments.occurrences,
  ],
};

const busy: MonthGridProps = {
  ...family,
  occurrences: [
    ...family.occurrences,
    timed("lesson", "Piano lesson", "2026-04-08T22:00:00Z", "2026-04-08T23:00:00Z", "#946492"),
    timed("dinner", "Family dinner", "2026-04-09T01:00:00Z", "2026-04-09T02:00:00Z", "#ae684f"),
  ],
};

const overflowDay: MonthGridProps = {
  ...busy,
  occurrences: busy.occurrences.filter(({ occurrence }) => occurrence.id !== "trip"),
};

export const MonthGridCases = Case.make(MonthGrid, {
  family: { props: family },
  busy: { props: busy },
  empty: { props: empty },
  wall: { props: { ...family, density: "wall", showWeekNumbers: true } },
} as const);

export const monthGridExampleProps = Schema.Struct({
  ...MonthGridProps.fields,
  responsiveSchedule: Schema.optionalKey(Schema.Boolean),
  progressState: Schema.optionalKey(Schema.Literals(["ready", "loading", "failed"])),
  loadingEvents: Schema.optionalKey(Schema.Boolean),
  frame: Schema.optionalKey(Schema.Literals(["full", "narrow"])),
});

const progress = new Map([
  ["2026-04-08", { done: 2, total: 3 }],
  ["2026-04-09", { done: 0, total: 1 }],
  ["2026-04-11", { done: 4, total: 4 }],
]);

export const MonthGridExample = Html.component({
  name: "MonthGridExample",
  props: monthGridExampleProps,
  model: Schema.Struct({ calendar: MonthGridProps, overflowDay: Schema.NullOr(Schema.String) }),
  message: MonthGridEvents,
}).make({
  init: ({ props }) => {
    const {
      responsiveSchedule: _,
      progressState: _progress,
      loadingEvents: _loading,
      frame: _frame,
      ...calendar
    } = props;

    return { calendar, overflowDay: null };
  },
  update: {
    PressedDay: ($, { day }) => $.evolve({ calendar: { ...$.model.calendar, selectedDay: day } }),
    PressedOccurrence: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({
        calendar: { ...$.model.calendar, selectedOccurrence: { day, calendarId, occurrenceId } },
      }),
    PressedOverflow: ($, { day }) => $.evolve({ overflowDay: day }),
    RequestedMonth: ($, { month }) => $.evolve({ calendar: { ...$.model.calendar, month } }),
  },
  view: (h, { calendar, overflowDay }) => {
    const counts =
      h.props.progressState === "ready"
        ? progress
        : h.props.progressState === "loading" || h.props.progressState === "failed"
          ? h.props.progressState
          : undefined;

    const display =
      h.props.responsiveSchedule === true && calendar.showWeekNumbers === true
        ? { ...calendar, showWeekNumbers: false }
        : calendar;

    const options = {
      props: display,
      responsiveSchedule: h.props.responsiveSchedule ?? false,
      loadingEvents: h.props.loadingEvents ?? false,
      onEmit: (event: MonthGridEvents) => event,
    };

    const grid =
      counts === undefined
        ? renderMonthGrid(h, options)
        : renderMonthGrid(h, { ...options, progress: counts });

    return h.div
      .class(`box-border grid w-full min-w-0 gap-2 ${h.props.frame === "narrow" ? "max-w-96" : ""}`)
      .children(
        grid,
        h.output.attr("role", "status").children(overflowDay ? `More events · ${overflowDay}` : ""),
      );
  },
});

export const MonthGridExampleCases = Case.make(MonthGridExample, {
  controlled: { props: busy },
  overflow: { props: overflowDay },
  responsive: { props: { ...family, showEventCounts: true, responsiveSchedule: true } },
  "responsive-narrow": {
    props: {
      ...overflowDay,
      showEventCounts: true,
      responsiveSchedule: true,
      frame: "narrow",
    },
  },
  chores: {
    props: {
      ...appointments,
      showEventCounts: true,
      responsiveSchedule: true,
      progressState: "ready",
    },
  },
  loading: {
    props: {
      ...empty,
      showEventCounts: true,
      responsiveSchedule: true,
      progressState: "loading",
      loadingEvents: true,
    },
  },
  empty: { props: { ...empty, responsiveSchedule: true, showEventCounts: true } },
  rtl: { props: { ...family, direction: "rtl", locale: "ar-EG" } },
  "week-numbers": { props: { ...family, showWeekNumbers: true } },
} as const);
