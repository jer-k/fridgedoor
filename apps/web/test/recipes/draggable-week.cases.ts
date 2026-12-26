import { Predicate, Result, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import {
  expandDates,
  isMovableCalendar,
  moveOccurrence,
  type CalendarDropTarget,
} from "@fridgedoor/calendar";
import { DateValue, Event, Override, ZonedValue } from "@fridgedoor/calendar/model";
import { calendarOccurrenceId, TimeGrid } from "@fridgedoor/calendar/ui/time-grid";
import { DragArea } from "@fridgedoor/components/dnd";
import { weekStart, zone } from "./calendar-fixtures.ts";
import { WeekMarkup } from "./week-markup.ts";
import "./draggable-week.css";

const slotMinutes = 60;

const weekEnd = "2026-11-08";

const Entry = Schema.Struct({
  event: Event,
  overrides: Schema.Array(Override),
  source: Schema.String,
});

const entries: ReadonlyArray<typeof Entry.Type> = [
  {
    event: Event.make({
      uid: "swim",
      calendarId: "family",
      title: "Swim practice",
      start: ZonedValue.make({ value: "2026-11-02T10:00:00", timeZone: zone }),
      end: ZonedValue.make({ value: "2026-11-02T11:00:00", timeZone: zone }),
      rrule: { freq: "DAILY", interval: 2, count: 3 },
    }),
    overrides: [],
    source: "local",
  },
  {
    event: Event.make({
      uid: "festival",
      calendarId: "family",
      title: "Street festival",
      start: DateValue.make({ value: "2026-11-03" }),
      end: DateValue.make({ value: "2026-11-04" }),
    }),
    overrides: [],
    source: "local",
  },
  {
    event: Event.make({
      uid: "delivery",
      title: "School calendar",
      calendarId: "school-feed",
      start: ZonedValue.make({ value: "2026-11-03T11:00:00", timeZone: zone }),
      end: ZonedValue.make({ value: "2026-11-03T12:00:00", timeZone: zone }),
    }),
    overrides: [],
    source: "ics",
  },
];

const range = { from: weekStart, to: weekEnd, timeZone: zone };

const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "full" });

const timeLabel = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", timeStyle: "short" });

const zones = new Map<string, { readonly target: CalendarDropTarget; readonly label: string }>();

for (let index = 0; index < 7; index++) {
  const time = Date.parse(weekStart) + index * 86_400_000;
  const day = new Date(time).toISOString().slice(0, 10);
  const label = dateLabel.format(time);
  zones.set(`${day}/all-day`, { target: { kind: "all-day", day }, label: `All day, ${label}` });

  for (let minutes = 0; minutes < 1440; minutes += slotMinutes) {
    zones.set(`${day}/${minutes}`, {
      target: { kind: "slot", day, minutes, slotMinutes, timeZone: zone },
      label: `${timeLabel.format(minutes * 60_000)}, ${label}`,
    });
  }
}

const zoneLabels = Array.from(zones, ([id, { label }]) => [id, label] as const);

const expanded = (entry: typeof Entry.Type) =>
  Result.getOrThrow(expandDates(entry.event, entry.overrides, range));

const Message = UiSchema.TaggedEnum({
  Dropped: { item: Schema.String, zone: Schema.String },
});

const DraggableWeek = Html.component({
  name: "DraggableWeek",
  props: Schema.Struct({ keyboard: Schema.optional(Schema.Boolean) }),
  model: Schema.Array(Entry),
  message: Message,
}).make({
  init: () => entries,
  update: {
    Dropped: ($, { item, zone: zoneId }) => {
      const drop = zones.get(zoneId);

      if (drop === undefined) return $.model;

      return $.set(
        $.model.map((entry) => {
          if (!isMovableCalendar(entry.source)) return entry;

          const occurrence = expanded(entry).find(
            (candidate) => calendarOccurrenceId(candidate) === item,
          );

          if (occurrence === undefined) return entry;

          const moved = moveOccurrence(entry.event, entry.overrides, occurrence, drop.target, {
            timeZone: zone,
          });

          return Result.isSuccess(moved) ? { ...entry, ...moved.success } : entry;
        }),
      );
    },
  },
  view: (h, model) => {
    const items = model.flatMap((entry) =>
      expanded(entry).map((occurrence) => ({
        occurrence,
        id: calendarOccurrenceId(occurrence),
        colour: isMovableCalendar(entry.source) ? "#5682ce" : "#71717a",
        canMove: isMovableCalendar(entry.source),
      })),
    );

    const movable = new Set(items.flatMap(({ canMove, id }) => (canMove ? [id] : [])));

    const labels = Object.fromEntries([
      ...zoneLabels,
      ...items.map(({ id, occurrence }) => [id, occurrence.event.title]),
    ]);

    return DragArea(h, {
      props: { pressDelay: 250, labels, keyboard: h.props.keyboard },
      onEmit: (event) =>
        Predicate.isTagged(event, "Dropped") ? Message.Dropped(event) : undefined,
      view: (area) =>
        area
          .root(h.main)
          .attr("data-draggable-week-recipe", "")
          .style({ blockSize: "min(85dvh, 800px)" })
          .children(
            TimeGrid(h, {
              props: {
                view: "week",
                startDay: weekStart,
                locale: "en-US",
                zone,
                slotMinutes,
                scrollToHour: 9,
                occurrences: items.map(({ occurrence, colour }) => ({ occurrence, colour })),
              },
              view: (grid) => WeekMarkup(h, grid, { drag: { area, movable } }),
            }),
            area.via === "pointer" && area.dragging !== null
              ? area
                  .preview(h.div)
                  .style({
                    background: "var(--fd-calendar-surface, Canvas)",
                    color: "var(--fd-calendar-text, CanvasText)",
                    border: "1px solid currentColor",
                    padding: "0.25rem",
                  })
                  .children(labels[area.dragging])
              : null,
            area.announcer(h.div),
            area.instructions(h.div),
          ),
    });
  },
});

/** A week of local and read-only events, with pointer and keyboard moves. */
export const DraggableWeekCases = Case.make(DraggableWeek, {
  week: { props: { keyboard: true } },
});
