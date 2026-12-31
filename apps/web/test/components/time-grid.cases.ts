import { DateValue, Event, UtcValue, type Occurrence } from "@fridgedoor/calendar/model";
import { Clock, Effect, Layer, Match, Schema } from "effect";
import { Button } from "#components/ui/button";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  calendarOccurrenceId,
  TimeGrid,
  TimeGridEvents,
  TimeGridProps,
} from "../../src/components/time-grid.ts";

function timed(id: string, title: string, startInstant: string, endInstant: string): Occurrence {
  const start = UtcValue.make({ value: startInstant });
  const end = UtcValue.make({ value: endInstant });

  return {
    id,
    uid: id,
    recurrenceId: start,
    start,
    end,
    startInstant,
    endInstant,
    overridden: false,
    event: Event.make({ uid: id, calendarId: "household", title, start, end }),
  };
}

function allDay(id: string, title: string, from: string, to: string): Occurrence {
  const start = DateValue.make({ value: from });
  const end = DateValue.make({ value: to });

  return {
    id,
    uid: id,
    recurrenceId: start,
    start,
    end,
    overridden: false,
    event: Event.make({ uid: id, calendarId: "school", title, start, end }),
  };
}

const appointments = [
  {
    occurrence: timed("repair", "Bike tune-up", "2026-10-14T16:00:00Z", "2026-10-14T18:00:00Z"),
    colour: "#387268",
  },
  {
    occurrence: timed("dentist", "Dentist", "2026-10-14T16:15:00Z", "2026-10-14T17:15:00Z"),
    colour: "#a35d38",
  },
  {
    occurrence: timed("aikido", "Aikido", "2026-10-14T16:30:00Z", "2026-10-14T17:15:00Z"),
    colour: "#82577e",
  },
  {
    occurrence: timed("garden", "Garden club", "2026-10-14T16:45:00Z", "2026-10-14T17:30:00Z"),
  },
];

const compactAppointments = [
  {
    occurrence: timed("repair", "Bike tune-up", "2026-10-14T16:10:00Z", "2026-10-14T16:55:00Z"),
    colour: "#387268",
  },
  {
    occurrence: timed("dentist", "Dentist", "2026-10-14T16:15:00Z", "2026-10-14T17:00:00Z"),
    colour: "#a35d38",
  },
  {
    occurrence: timed("garden", "Garden club", "2026-10-14T16:20:00Z", "2026-10-14T17:05:00Z"),
    colour: "#82577e",
  },
  {
    occurrence: timed("walk", "Morning walk", "2026-10-14T16:30:00Z", "2026-10-14T17:15:00Z"),
    colour: "#52758b",
  },
];

const schoolCall = timed(
  "call",
  "Call the school office",
  "2026-10-14T17:45:00Z",
  "2026-10-14T18:15:00Z",
);

const compactSchedule = [
  ...compactAppointments,
  { occurrence: allDay("monday", "Reading challenge", "2026-10-12", "2026-10-13") },
  { occurrence: allDay("tuesday", "Reading challenge", "2026-10-13", "2026-10-14") },
  { occurrence: allDay("trip", "Coast trip", "2026-10-14", "2026-10-17") },
  {
    occurrence: timed("pickup", "Package pickup", "2026-10-14T17:15:00Z", "2026-10-14T17:25:00Z"),
    colour: "#387268",
  },
  { occurrence: schoolCall },
  { occurrence: timed("tea", "Tea", "2026-10-14T18:30:00Z", "2026-10-14T18:45:00Z") },
  { occurrence: timed("practice", "Practice", "2026-10-14T20:00:00Z", "2026-10-14T20:14:00Z") },
  { occurrence: timed("lunch", "Lunch", "2026-10-14T19:00:00Z", "2026-10-14T19:20:00Z") },
  { occurrence: timed("choir", "Choir", "2026-10-14T19:30:00Z", "2026-10-14T19:54:00Z") },
];

const householdWeek: TimeGridProps = {
  view: "week",
  startDay: "2026-10-12",
  zone: "America/Los_Angeles",
  locale: "en-US",
  pageNavigation: true,
  occurrences: [
    { occurrence: allDay("break", "School break", "2026-10-12", "2026-10-16"), colour: "#587334" },
    { occurrence: allDay("fair", "Book fair", "2026-10-14", "2026-10-15"), colour: "#a35d38" },
    { occurrence: allDay("inset", "Teacher workday", "2026-10-14", "2026-10-15") },
    { occurrence: timed("walk", "Creek walk", "2026-10-13T16:00:00Z", "2026-10-13T17:30:00Z") },
    ...appointments,
    {
      occurrence: timed(
        "library",
        "Library pickup",
        "2026-10-15T16:30:00Z",
        "2026-10-15T17:15:00Z",
      ),
    },
  ],
};

const now = Date.parse("2026-10-14T16:15:00Z");

const nanos = BigInt(now) * 1_000_000n;

const live = Clock.Clock.defaultValue();

const clock = Layer.succeed(Clock.Clock, {
  currentTimeMillis: Effect.succeed(now),
  currentTimeMillisUnsafe: () => now,
  currentTimeNanos: Effect.succeed(nanos),
  currentTimeNanosUnsafe: () => nanos,
  monotonicTimeNanos: live.monotonicTimeNanos,
  monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
  sleep: () => Effect.never,
});

export const timeGridExampleProps = Schema.Struct({
  ...TimeGridProps.fields,
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
  pagedSchedule: Schema.optionalKey(Schema.Boolean),
  showToolbar: Schema.optionalKey(Schema.Boolean),
});

const resizeWeek = {
  ...householdWeek,
  startDay: "2026-10-13",
  dayCount: 3,
  pagedSchedule: true,
  occurrences: [{ occurrence: schoolCall }],
  editableOccurrenceIds: [calendarOccurrenceId(schoolCall)],
} satisfies typeof timeGridExampleProps.Type;

const ClickedChores = Schema.TaggedStruct("ClickedChores", {});

const ExampleMessage = Schema.Union([TimeGridEvents, ClickedChores]);

function status(
  press: typeof ExampleMessage.Type | null,
  occurrences: TimeGridProps["occurrences"],
) {
  switch (press?._tag) {
    case "PressedOccurrence":
      return occurrences.find(
        ({ occurrence }) =>
          occurrence.id === press.occurrenceId && occurrence.event.calendarId === press.calendarId,
      )?.occurrence.event.title;
    case "PressedSlot":
      return press.instant;
    case "PressedOverflow":
      return `${press.day} · ${press.hiddenCount} more`;
    case "PressedDay":
      return press.day;
    case "RequestedWeek":
      return `Week of ${press.startDay}`;
    case "RequestedOccurrenceResize":
      return `Resize requested · ${press.day}`;
    case "RequestedOccurrenceChange":
      return `Change requested · ${press.change.day}`;
    case "ClickedChores":
      return "Chores requested";
    default:
      return "";
  }
}

export const TimeGridExample = Html.component({
  name: "OrchardTimeGrid",
  props: timeGridExampleProps,
  model: Schema.Struct({ press: Schema.NullOr(ExampleMessage) }),
  message: ExampleMessage,
  events: TimeGridEvents,
}).make({
  init: () => ({ press: null }),
  update: ($, press) =>
    Match.value(press).pipe(
      Match.tag("ClickedChores", (message) => $.evolve({ press: message })),
      Match.orElse((event) => $.evolve({ press: event }).emit(event)),
    ),
  view: (h, { press }) => {
    const { density, pagedSchedule, showToolbar, ...props } = h.props;

    return h.div
      .attr("data-density", density)
      .class(
        "mx-auto box-border max-inline-[105rem] p-(--fd-orchard-gap)",
        pagedSchedule && "block-[min(85dvh,54rem)]",
      )
      .children(
        TimeGrid(h, {
          ...(pagedSchedule && { pagedSchedule }),
          toolbarAction: showToolbar
            ? Button(h, { label: "Chores", onPress: ClickedChores.make({}) })
            : undefined,
          props: {
            ...props,
            ...(press?._tag === "PressedDay" && { selectedDay: press.day }),
            ...(press?._tag === "PressedSlot" && {
              selectedSlot: { day: press.day, minutes: press.minutes },
            }),
            ...(press?._tag === "PressedOccurrence" && {
              selectedOccurrence: {
                day: press.day,
                calendarId: press.calendarId,
                occurrenceId: press.occurrenceId,
              },
            }),
          },
          onEmit: (event) => event,
        }),
        h.output
          .attrs({ role: "status", "aria-label": "Last action" })
          .children(status(press, props.occurrences)),
      );
  },
});

const compactWeek = {
  ...householdWeek,
  pagedSchedule: true,
  occurrences: compactSchedule,
} satisfies typeof timeGridExampleProps.Type;

export const OrchardTimeGridCases = Case.make(TimeGridExample, {
  week: { props: householdWeek, layer: clock },
  narrow: {
    props: { ...householdWeek, startDay: "2026-10-13", dayCount: 3 },
    layer: clock,
  },
  "compact-week": { props: compactWeek, layer: clock },
  "calendar-week": { props: { ...compactWeek, showToolbar: true }, layer: clock },
  "compact-week-wall": {
    props: {
      ...compactWeek,
      density: "wall",
    },
    layer: clock,
  },
  "narrow-week-wall": {
    props: {
      ...householdWeek,
      density: "wall",
      pagedSchedule: true,
      startDay: "2026-10-13",
      dayCount: 3,
      occurrences: [
        ...compactSchedule,
        { occurrence: allDay("library", "Library", "2026-10-14", "2026-10-15") },
        { occurrence: allDay("concert", "Concert", "2026-10-14", "2026-10-15") },
        { occurrence: timed("night", "Night bus", "2026-10-15T05:15:00Z", "2026-10-15T05:45:00Z") },
      ],
    },
    layer: clock,
  },
  "compact-day": {
    props: {
      ...compactWeek,
      view: "day",
      pageNavigation: false,
      startDay: "2026-10-14",
    },
    layer: clock,
  },
  "resize-week": { props: resizeWeek, layer: clock },
  "resize-week-wall": { props: { ...resizeWeek, density: "wall" }, layer: clock },
  wall: {
    props: { ...householdWeek, density: "wall" },
    layer: clock,
  },
  day: {
    props: {
      ...householdWeek,
      view: "day",
      pageNavigation: false,
      startDay: "2026-10-14",
      occurrences: appointments,
    },
    layer: clock,
  },
  "spring-forward": {
    props: {
      ...householdWeek,
      view: "day",
      startDay: "2026-03-08",
      pageNavigation: false,
      scrollToHour: 2,
      occurrences: [
        {
          occurrence: timed("walk", "Sunrise walk", "2026-03-08T10:00:00Z", "2026-03-08T11:00:00Z"),
        },
      ],
    },
    layer: clock,
  },
} as const);
