import { agendaGroups, type LayoutItem } from "@fridgedoor/calendar/layout";
import type { Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import type { Member } from "@fridgedoor/domain/members";
import { repeatedCalendarTime } from "./calendar-time-zones.ts";
import type { Html } from "effect/ui/html";
import { EmptyState } from "#components/ui/empty-state";
import { Heading } from "#components/ui/heading";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { DialogTrigger } from "effect/ui/kit";
import { ChoreList, type ChoreItem } from "./chore-list.ts";
import "./people-view.css";

type Person = typeof Member.Type;

type Calendar = typeof StoredCalendar.Type;

type PeopleEvent = {
  readonly day: string;
  readonly calendarId: string;
  readonly occurrenceId: string;
};

type PeopleScheduleProps<M> = {
  readonly date: string;
  readonly range: { readonly from: string; readonly to: string };
  readonly timeZone: string;
  readonly locale: string;
  readonly members: ReadonlyArray<Person>;
  readonly calendars: ReadonlyArray<Calendar>;
  readonly occurrences: ReadonlyArray<Occurrence>;
  readonly member?: string | undefined;
  readonly popupId: string;
  readonly openTriggerId?: string | undefined;
  readonly hasEventsRead?: boolean;
  readonly chores?:
    | {
        readonly items: ReadonlyArray<typeof ChoreItem.Type>;
        readonly onChore: (event: { identity: string }) => M;
      }
    | undefined;
  readonly onPress: (event: PeopleEvent) => M;
};

type Entry = { readonly item: LayoutItem; readonly calendar: Calendar };

const colourValue = (colour: string) =>
  /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu.test(colour.trim())
    ? colour.trim()
    : undefined;

/** Identify a People schedule button by its date and calendar-scoped occurrence. */
export const peopleDetailTriggerId = <M>(h: Html.H<M>, event: PeopleEvent) =>
  h.id("people-event-details", JSON.stringify([event.day, event.calendarId, event.occurrenceId]));

/** Mark both ends of each overlap in a column ordered by actual start time. */
function conflicts(entries: ReadonlyArray<Entry>) {
  const overlapping = new Set<Occurrence>();
  let latest: { readonly occurrence: Occurrence; readonly end: string } | undefined;

  for (const {
    item: { occurrence },
  } of entries) {
    if (!("startInstant" in occurrence) || occurrence.event.transparency === "transparent") {
      continue;
    }

    const { startInstant, endInstant } = occurrence;

    if (startInstant >= endInstant) continue;

    if (latest && startInstant < latest.end) {
      overlapping.add(latest.occurrence);
      overlapping.add(occurrence);
    }

    if (latest === undefined || endInstant > latest.end) latest = { occurrence, end: endInstant };
  }

  return overlapping;
}

/** Draw one day's events as written member columns with a separate ownerless schedule. */
export function PeopleSchedule<M>(h: Html.H<M>, props: PeopleScheduleProps<M>) {
  const { date, range, timeZone, locale, members, calendars, occurrences, member } = props;
  const calendarsById = new Map(calendars.map((calendar) => [calendar.value.id, calendar]));
  const entriesByOwner = new Map<string | null, Entry[]>();
  const items = agendaGroups(occurrences, range, timeZone)[0]?.items ?? [];

  for (const item of items) {
    const calendar = calendarsById.get(item.occurrence.event.calendarId);

    if (calendar === undefined) continue;

    const entry = { item, calendar };
    const entries = entriesByOwner.get(calendar.ownerId);

    if (entries === undefined) entriesByOwner.set(calendar.ownerId, [entry]);
    else entries.push(entry);
  }

  const columns = members
    .filter(({ id }) => member === undefined || id === member)
    .map(({ id, name, colour }) => ({ id, name, colour }));

  const chores = Map.groupBy(props.chores?.items ?? [], (row) => row.ownerId);
  const known = new Set(columns.map(({ id }) => id));

  const missing = Array.from(chores.keys()).filter(
    (id) => id !== null && !known.has(id) && (member === undefined || member === id),
  );

  const shared = calendars.some(({ ownerId }) => ownerId === null) || chores.has(null);
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });

  const offsetClock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
    timeZone,
  });

  const time = ({ occurrence, continuesBefore, continuesAfter }: LayoutItem) => {
    if (!("startInstant" in occurrence))
      return continuesBefore || continuesAfter ? "All day · Continues" : "All day";

    const { startInstant, endInstant } = occurrence;
    const start = Temporal.Instant.from(startInstant).toZonedDateTimeISO(timeZone);
    const end = Temporal.Instant.from(endInstant).toZonedDateTimeISO(timeZone);

    const clockPart = (instant: string, value: Temporal.ZonedDateTime) => {
      const formatter =
        start.offset !== end.offset || repeatedCalendarTime(value) ? offsetClock : clock;

      return h.time
        .class("calendar-people-clock")
        .attr("datetime", instant)
        .children(formatter.format(value.epochMilliseconds));
    };

    if (continuesBefore && continuesAfter) return "Continues all day";

    if (continuesBefore) return ["Until ", clockPart(endInstant, end)];

    if (continuesAfter) return ["From ", clockPart(startInstant, start), " · Continues"];

    if (startInstant === endInstant) return clockPart(startInstant, start);

    return [clockPart(startInstant, start), " – ", clockPart(endInstant, end)];
  };

  const choreHeading = (title: string) =>
    h.div
      .class("calendar-people-inset")
      .children(Text(h, { element: h.h3, strong: true, tone: "muted", children: [title] }));

  const column = (id: string | null, name: string, colour?: string) => {
    const entries = entriesByOwner.get(id) ?? [];
    const overlapping = conflicts(entries);
    const allDay = entries.filter(({ item }) => item.allDay);
    const timed = entries.filter(({ item }) => !item.allDay);
    const headingId = h.id("people-heading", JSON.stringify(id));

    const renderEntry = ({ item, calendar }: Entry) => {
      const { occurrence } = item;
      const press = { day: date, calendarId: calendar.value.id, occurrenceId: occurrence.id };
      const triggerId = peopleDetailTriggerId(h, press);
      const conflict = overlapping.has(occurrence);

      return h.li
        .key(triggerId)
        .attr("data-completion-action", triggerId)
        .children(
          DialogTrigger(h, {
            element: h.button
              .class("calendar-people-event")
              .attrs({ id: triggerId, type: "button" }),
            props: { popupId: props.popupId, open: props.openTriggerId === triggerId },
            onPress: props.onPress(press),
          }).children(
            h.span
              .class("calendar-people-timing")
              .children(
                time(item),
                conflict && h.span.class("calendar-people-conflict").children(" · Overlap"),
              ),
            h.span
              .class("calendar-people-title")
              .children(occurrence.event.title.trim() || "Untitled event"),
            h.span.class("calendar-people-source").children(
              h.span
                .class("calendar-people-calendar-mark")
                .attr("aria-hidden", "true")
                .style({ "--calendar-people-colour": colourValue(calendar.value.colour) }),
              calendar.value.name,
            ),
          ),
        );
    };

    const rows = chores.get(id) ?? [];
    const includesEvents = id === null ? member === undefined : known.has(id);

    return h.section
      .key(JSON.stringify(id))
      .class("calendar-people-column")
      .attr("aria-labelledby", headingId)
      .children(
        h.div.class("calendar-people-heading").children(
          Heading(h, {
            level: 2,
            id: headingId,
            children: [
              colour &&
                h.span
                  .class("calendar-people-member-mark")
                  .attr("aria-hidden", "true")
                  .style({ "--calendar-people-colour": colourValue(colour) }),
              h.bdi.children(name),
            ],
          }),
        ),
        props.chores !== undefined &&
          h.div
            .class("calendar-people-chores")
            .children(
              rows.some((item) => !item.carried) && choreHeading("Chores"),
              rows.some((item) => !item.carried) && ChoreList(h, rows, false, props.chores.onChore),
              rows.some((item) => item.carried) && choreHeading("Carried forward"),
              rows.some((item) => item.carried) && ChoreList(h, rows, true, props.chores.onChore),
            ),
        h.div
          .class("calendar-people-all-day")
          .attr("data-after-chores", rows.length > 0 && entries.length > 0 ? "" : undefined)
          .children(
            allDay.length > 0 &&
              Stack(h, { element: h.ul, gap: "xsmall", children: allDay.map(renderEntry) }),
          ),
        timed.length > 0
          ? Stack(h, { element: h.ul, gap: "xsmall", children: timed.map(renderEntry) })
          : entries.length === 0 && includesEvents && props.hasEventsRead !== false
            ? h.div
                .class("calendar-people-inset")
                .children(Text(h, { tone: "muted", children: ["No events scheduled."] }))
            : null,
      );
  };

  return columns.length === 0 && missing.length === 0 && !shared && props.hasEventsRead !== false
    ? EmptyState(h, { title: "No events scheduled." })
    : h.div
        .class("calendar-people-schedule")
        .attr("data-chores", props.chores === undefined ? undefined : "")
        .children(
          columns.map(({ id, name, colour }) => column(id, name, colour)),
          missing.map((id) => column(id, "Unknown member · " + id)),
          shared && column(null, "Shared / unassigned"),
        );
}
