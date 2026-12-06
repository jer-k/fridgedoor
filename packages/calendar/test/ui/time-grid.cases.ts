import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Pager } from "@fridgedoor/components/pager";
import { Clock, Effect, Layer, Schema } from "effect";
import { addDays } from "../../src/layout-dates.ts";
import type { Occurrence } from "../../src/model-entry.ts";
import { date, event, utc } from "../../src/testing.ts";
import { TimeGrid, TimeGridProps } from "../../src/ui/time-grid.ts";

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

const colours = ["#5682ce", "#af576b", "#258674", "#ad692f", "#8b69ad"];

function coloured(occurrences: ReadonlyArray<Occurrence>) {
  return occurrences.map((occurrence, index) => ({
    occurrence,
    colour: colours[index % colours.length] ?? "#5682ce",
  }));
}

/** A Clock stopped at `instant`, so the now line stays put. */
export function fixedClock(instant: string) {
  const now = Date.parse(instant);
  const nanos = BigInt(now) * 1_000_000n;
  const live = Clock.Clock.defaultValue();

  return Layer.succeed(Clock.Clock, {
    currentTimeMillis: Effect.succeed(now),
    currentTimeMillisUnsafe: () => now,
    currentTimeNanos: Effect.succeed(nanos),
    currentTimeNanosUnsafe: () => nanos,
    monotonicTimeNanos: live.monotonicTimeNanos,
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    sleep: () => Effect.never,
  });
}

/** Empty display range used in fixtures and behavior tests. */
export const emptyGrid: TimeGridProps = {
  view: "week",
  startDay: "2026-11-01",
  zone: "America/Los_Angeles",
  locale: "en-US",
  occurrences: [],
};

/** Four overlapping appointments on November 1. */
export const dense = coloured([
  timed("market", "Farmers’ market", "2026-11-01T17:00:00Z", "2026-11-01T19:00:00Z"),
  timed("piano", "Piano lesson", "2026-11-01T17:30:00Z", "2026-11-01T18:30:00Z"),
  timed("dentist", "Dentist", "2026-11-01T18:00:00Z", "2026-11-01T18:45:00Z"),
  timed("cafe", "Lunch at Juniper", "2026-11-01T19:00:00Z", "2026-11-01T20:30:00Z"),
]);

const multiDay = coloured([
  allDay("visit", "Grandparents visiting", "2026-10-31", "2026-11-03"),
  allDay("camp", "Art camp", "2026-11-02", "2026-11-06"),
  allDay("birthday", "Maya’s birthday", "2026-11-02", "2026-11-03"),
  timed("train", "Overnight train", "2026-11-01T05:00:00Z", "2026-11-01T15:00:00Z"),
]);

/** Day with repeated local times and an event that crosses the fold. */
export const foldGrid: TimeGridProps = {
  ...emptyGrid,
  view: "day",
  scrollToHour: 1,
  occurrences: coloured([
    timed("first", "Early bakery run", "2026-11-01T08:30:00Z", "2026-11-01T08:45:00Z"),
    timed("walk", "Fall-back walk", "2026-11-01T08:50:00Z", "2026-11-01T09:10:00Z"),
    timed("second", "Late bakery run", "2026-11-01T09:30:00Z", "2026-11-01T09:45:00Z"),
  ]),
};

/** Day with a skipped local hour. */
export const gapGrid: TimeGridProps = {
  ...emptyGrid,
  view: "day",
  startDay: "2026-03-08",
  scrollToHour: 1,
  occurrences: coloured([
    timed("walk", "Early walk", "2026-03-08T09:00:00Z", "2026-03-08T09:30:00Z"),
    timed("coffee", "Coffee", "2026-03-08T10:00:00Z", "2026-03-08T10:45:00Z"),
  ]),
};

/** Three-day display with spanning bars and overflow. */
export const multiDayGrid: TimeGridProps = {
  ...emptyGrid,
  dayCount: 3,
  occurrences: multiDay,
  selectedDay: "2026-11-02",
};

/** A household week of all-day and timed appointments. */
export const demos = [
  ...multiDay,
  ...dense.filter(({ occurrence }) => occurrence.id !== "dentist"),
  ...coloured([
    timed("library", "Library volunteer shift", "2026-11-02T17:00:00Z", "2026-11-02T18:30:00Z"),
    timed("bake", "Bake sourdough", "2026-11-03T17:00:00Z", "2026-11-03T19:30:00Z"),
    timed("soccer", "Soccer practice", "2026-11-04T23:00:00Z", "2026-11-05T00:30:00Z"),
    timed("school", "School conference", "2026-11-05T19:00:00Z", "2026-11-05T20:00:00Z"),
    timed("lunch", "Lunch with Alex", "2026-11-06T20:00:00Z", "2026-11-06T21:30:00Z"),
    timed("hike", "Hike at Fern Canyon", "2026-11-07T16:30:00Z", "2026-11-07T20:00:00Z"),
  ]),
];

/** Consumer markup shared by the examples, demos and Scene. */
export function TimeGridMarkup<M>(
  h: Html.Tags<M>,
  timeGrid: Component.Headless.Parts<typeof TimeGrid>,
  density: "wall" | "standard" = "standard",
) {
  const eventButton = (event: (typeof timeGrid.allDayEvents)[number]) =>
    event
      .button(h.button.key(event.key))
      .children(
        event.allDay ? null : event.timePart(h.span).children(event.time),
        event.titlePart(h.span).children(event.title),
      );

  const showStrip =
    timeGrid.allDayEvents.length > 0 ||
    timeGrid.days.some(({ overflow }) => overflow !== undefined);

  return timeGrid
    .root(h.section)
    .attr("data-density", density)
    .children(
      timeGrid.scrollToNow(h.button).children(timeGrid.scrollToNowLabel),
      timeGrid.frame(h.div).children(
        timeGrid.schedule(h.div).children(
          timeGrid.dayBand(h.div).children(
            timeGrid
              .dayHeaders(h.div)
              .children(
                timeGrid.days.map(({ day, header, label }) =>
                  header(h.button.key(day)).children(label),
                ),
              ),
            showStrip &&
              timeGrid.allDayStrip(h.div).children(
                timeGrid.allDayLabelPart(h.span).children(timeGrid.allDayLabel),
                timeGrid.allDayEvents.map(eventButton),
                timeGrid.days.map(({ day, overflow }) =>
                  overflow?.button(h.button.key(day)).children(overflow.label),
                ),
              ),
          ),
          timeGrid.scroller(h.div).children(
            timeGrid.timeline(h.div).children(
              timeGrid
                .timeAxis(h.div)
                .children(
                  timeGrid.hours.map(({ hour, label, labelPart }) =>
                    labelPart(h.span.key(String(hour))).children(label),
                  ),
                ),
              timeGrid.days.map(({ day, column, slots, events, nowLine }) =>
                column(h.div.key(day)).children(
                  slots.map(({ key, button }) => button(h.button.key(key))),
                  events.map(eventButton),
                  nowLine?.(h.div),
                ),
              ),
            ),
          ),
        ),
      ),
    );
}

const ExampleMessage = UiSchema.TaggedEnum({
  PressedGridDay: { day: Schema.String },
  PressedGridSlot: { day: Schema.String, minutes: Schema.Int, instant: Schema.String },
  PressedGridOccurrence: {
    day: Schema.String,
    calendarId: Schema.String,
    occurrenceId: Schema.String,
  },
  PressedGridOverflow: { day: Schema.String, hiddenCount: Schema.Int },
});

const ExampleProps = Schema.Struct({
  grid: TimeGridProps,
  showToday: Schema.optionalKey(Schema.Boolean),
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
  look: Schema.optionalKey(Schema.Literals(["gallery", "ambient", "fridge-door"])),
  heading: Schema.optionalKey(Schema.String),
});

const offDate = fixedClock("2026-11-12T18:15:00Z");

const onDate = fixedClock("2026-11-02T18:15:00Z");

function example(name: string) {
  return Html.component({
    name,
    props: ExampleProps,
    model: Schema.Struct({
      status: Schema.String,
      selection: Schema.Struct({
        selectedSlot: TimeGridProps.fields.selectedSlot,
        selectedDay: TimeGridProps.fields.selectedDay,
        selectedOccurrence: TimeGridProps.fields.selectedOccurrence,
      }),
    }),
    message: ExampleMessage,
  }).make({
    init: () => ({ status: "", selection: {} }),
    update: {
      PressedGridDay: ($, { day }) =>
        $.evolve({ status: day, selection: { ...$.model.selection, selectedDay: day } }),
      PressedGridSlot: ($, { day, minutes, instant }) =>
        $.evolve({
          status: instant,
          selection: { ...$.model.selection, selectedSlot: { day, minutes } },
        }),
      PressedGridOccurrence: ($, { day, calendarId, occurrenceId }) => {
        const title = $.props.grid.occurrences.find(
          ({ occurrence }) =>
            occurrence.id === occurrenceId && occurrence.event.calendarId === calendarId,
        )?.occurrence.event.title;

        return $.evolve({
          status: title ?? occurrenceId,
          selection: {
            ...$.model.selection,
            selectedOccurrence: { day, calendarId, occurrenceId },
          },
        });
      },
      PressedGridOverflow: ($, { day, hiddenCount }) =>
        $.evolve({ status: `${day} · ${hiddenCount} more` }),
    },
    view: (h, model) =>
      h.main
        .attr("data-look", h.props.look)
        .style({
          display: "grid",
          gridTemplateRows: "auto minmax(0, 1fr) auto",
          height: "min(90dvh, 1000px)",
          maxWidth: "1700px",
          marginInline: "auto",
          minWidth: "0",
        })
        .children(
          h.header.children(
            h.props.heading === undefined
              ? null
              : h.h1
                  .style({
                    fontFamily: "var(--fd-calendar-heading-font)",
                    fontSize: "clamp(1.6rem, 3vw, 2.3rem)",
                    margin: "0",
                    padding: "0.55em 0.55em 0.35em",
                  })
                  .children(h.props.heading),
          ),
          TimeGrid(h, {
            props: { ...h.props.grid, ...model.selection },
            onEmit: {
              PressedDay: (event) => ExampleMessage.PressedGridDay(event),
              PressedSlot: (event) => ExampleMessage.PressedGridSlot(event),
              PressedOccurrence: (event) => ExampleMessage.PressedGridOccurrence(event),
              PressedOverflow: (event) => ExampleMessage.PressedGridOverflow(event),
            },
            view: (timeGrid) => TimeGridMarkup(h, timeGrid, h.props.density),
          }),
          h.output.attr("role", "status").children(model.status),
        ),
  });
}

const TimeGridExample = Component.provide(example("TimeGridExample"), (props) =>
  props.showToday ? onDate : offDate,
);

const TimeGridDemo = Component.provide(example("TimeGridDemo"), onDate, { local: true });

/** TimeGrid workbench fixtures for layout, clock and interaction tests. */
export const TimeGridCases = Case.make(TimeGridExample, {
  empty: { props: { grid: emptyGrid } },
  "dense-overlaps": {
    props: { grid: { ...emptyGrid, view: "day", occurrences: dense } },
  },
  "multi-day": {
    props: { grid: multiDayGrid, showToday: true },
  },
  "fall-back": { props: { grid: foldGrid } },
  "spring-forward": { props: { grid: gapGrid } },
  "wall-density": {
    props: {
      grid: { ...emptyGrid, dayCount: 3, occurrences: demos },
      density: "wall",
      showToday: true,
    },
  },
  "now-line": {
    props: {
      grid: { ...emptyGrid, startDay: "2026-10-27", occurrences: demos },
      showToday: true,
    },
  },
  narrow: {
    props: {
      grid: { ...emptyGrid, startDay: "2026-10-31", dayCount: 3, occurrences: demos },
      showToday: true,
    },
  },
});

/** Gallery, Ambient and Fridge Door treatments of the same household schedule. */
export const TimeGridDemos = Case.make(TimeGridDemo, {
  gallery: {
    props: {
      grid: { ...emptyGrid, occurrences: demos },
      look: "gallery",
      heading: "November 1–7, 2026",
    },
  },
  ambient: {
    props: {
      grid: { ...emptyGrid, occurrences: demos },
      look: "ambient",
      heading: "November 1–7, 2026",
    },
  },
  "fridge-door": {
    props: {
      grid: { ...emptyGrid, occurrences: demos },
      look: "fridge-door",
      heading: "November 1–7, 2026",
    },
  },
});

const PagerMessage = UiSchema.TaggedEnum({
  RequestedWeek: { index: Schema.Int },
});

const WeekPagerExample = Html.component({
  name: "WeekPagerExample",
  model: Schema.Struct({ index: Schema.Int }),
  message: PagerMessage,
}).make({
  init: () => ({ index: 0 }),
  update: { RequestedWeek: ($, { index }) => $.evolve({ index }) },
  view: (h, model) =>
    Pager(h, {
      props: {
        index: model.index,
        label: "Calendar weeks",
        roleDescription: "week pager",
        mouse: true,
      },
      onEmit: { RequestedPage: ({ index }) => PagerMessage.RequestedWeek({ index }) },
      view: (pager) =>
        pager.root(h.section).children(
          h.div
            .style({ display: "flex", gap: "8px", marginBlockEnd: "8px" })
            .children(
              pager.previous(h.button).style({ minHeight: "44px" }).children("Previous week"),
              pager.next(h.button).style({ minHeight: "44px" }).children("Next week"),
            ),
          pager
            .viewport(h.div)
            .attrs({ role: "group", "aria-label": "Week pages" })
            .style({ height: "min(75dvh, 780px)" })
            .children(
              pager.track(h.div).children(
                pager.pages.map(({ index, page }) => {
                  const startDay = addDays(emptyGrid.startDay, index * 7);

                  return page(h.article.key(String(index))).children(
                    TimeGrid(h, {
                      key: String(index),
                      props: {
                        ...emptyGrid,
                        startDay,
                        occurrences: demos,
                        labels: { grid: `Week of ${startDay}` },
                      },
                      view: (timeGrid) => TimeGridMarkup(h, timeGrid),
                    }),
                  );
                }),
              ),
            ),
          pager
            .announcer(h.p)
            .children(
              pager.announcedIndex === null
                ? ""
                : `Week of ${addDays(emptyGrid.startDay, pager.announcedIndex * 7)}`,
            ),
        ),
    }),
});

/** Horizontal Pager whose pages contain independently scrolling time grids. */
export const WeekPagerCases = Case.make(
  Component.provide(WeekPagerExample, onDate, { local: true }),
  {
    "time-grid": {},
  },
);
