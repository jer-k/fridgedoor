import { CalendarDetails, dayDetails, eventDetails } from "#components/calendar-details";
import { CalendarPager } from "#components/calendar-pager";
import {
  TimeGrid,
  TimeGridEvents,
  calendarOccurrenceId,
  timeGridOccurrenceKey,
} from "#components/time-grid";
import { ListEventOccurrences } from "#queries/calendar";
import { Occurrence } from "@fridgedoor/calendar/model";
import { StoredCalendar, type OccurrenceQuery as QuerySchema } from "@fridgedoor/domain/calendar";
import { Member } from "@fridgedoor/domain/members";
import { Match, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Renderer, Router, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { AppRoute, CalendarRoute } from "../routes.ts";
import {
  CalendarDate,
  calendarDateLabel,
  calendarDateRange,
  calendarDayRange,
  calendarPeriod,
  calendarPeriodLabel,
  occurrencesOnDay,
} from "#domain/day-range";
import { OpenEventEditor } from "./event-draft.ts";
import { EditLocalEventAction } from "./event-editor.ts";
import { eventPreparationEditor } from "./event-preparation-editor.ts";
import { eventTravelEditor } from "./event-travel-editor.ts";

export const compactCalendarMedia = "(width < 720px)";

const TimeViewProps = Schema.Struct({
  route: CalendarRoute,
  date: CalendarDate,
  view: Schema.Literals(["day", "week"]),
  dayCount: Schema.Literals([1, 3, 7]),
  timeZone: Schema.String,
  locale: Schema.String,
  members: Schema.Array(Member),
  calendars: Schema.Array(StoredCalendar),
});

type TimeViewProps = typeof TimeViewProps.Type;

type OccurrenceQuery = typeof QuerySchema.Type;

function periodQuery(props: TimeViewProps, startDay: string, count: number): OccurrenceQuery {
  const { query } = calendarDateRange(Temporal.PlainDate.from(startDay), count, props.timeZone);
  const { member } = props.route.search;

  return member === undefined ? query : { ...query, members: [member] };
}

function matchesQuery(left: OccurrenceQuery, right: OccurrenceQuery) {
  return (
    left.from === right.from &&
    left.to === right.to &&
    left.timeZone === right.timeZone &&
    left.members?.[0] === right.members?.[0]
  );
}

const SelectionFields = Schema.Struct({
  day: CalendarDate,
  trigger: Schema.String,
  occurrence: Schema.optional(Schema.String),
});

const Selection = Schema.Struct({
  ...SelectionFields.fields,
  snapshot: Schema.optional(Occurrence),
  pinnedDate: Schema.optional(CalendarDate),
  timeZone: Schema.String,
});

const Message = UiSchema.TaggedEnum({
  SelectedDetails: SelectionFields.fields,
  SelectedListedEvent: { occurrence: Schema.String },
  ClosedDetails: {},
  ClickedEditEvent: OpenEventEditor.fields,
  ClickedRetry: {},
  ChangedPeriod: { index: Schema.Int },
  RequestedPeriod: { index: Schema.Int },
  RequestedWeek: { request: TimeGridEvents.cases.RequestedWeek },
  NavigatedFromGrid: { day: CalendarDate, minutes: Schema.optionalKey(Schema.Int) },
  ReceivedOccurrences: {},
});

const Events = UiSchema.TaggedEnum({ ClickedRetry: {}, ClickedEditEvent: OpenEventEditor.fields });

const ActiveTarget = Renderer.ref<HTMLButtonElement>("CalendarTimeViewTarget");

const DetailClose = Renderer.ref<HTMLButtonElement>("CalendarTimeViewDetailClose");

const targetKey = (day: string, minutes?: number) =>
  JSON.stringify(minutes === undefined ? [day] : [day, minutes]);

const targetRef = (day: string, minutes?: number) => ActiveTarget.at(targetKey(day, minutes));

const retainedAfterZoneChange = (selection: typeof Selection.Type | null, props: TimeViewProps) =>
  selection?.snapshot !== undefined &&
  selection.timeZone !== props.timeZone &&
  selection.pinnedDate === props.route.search.date;

function findEvent(
  id: string | undefined,
  props: TimeViewProps,
  reads: ReadonlyArray<{
    readonly args: OccurrenceQuery;
    readonly result: AsyncResult.AsyncResult<ReadonlyArray<Occurrence>, unknown>;
  }>,
) {
  if (id === undefined) return undefined;

  const period = calendarPeriod(props.date, props.dayCount);
  const query = periodQuery(props, period.dateAt(period.index), period.daysAt(period.index));
  const result = reads.find(({ args }) => matchesQuery(args, query))?.result;

  return result !== undefined && AsyncResult.isSuccess(result)
    ? result.value.find((item) => calendarOccurrenceId(item) === id)
    : undefined;
}

function selectDetails(event: typeof TimeGridEvents.Type) {
  return Match.valueTags(event, {
    RequestedWeek: (request) => Message.RequestedWeek({ request }),
    PressedOccurrence: (event) => {
      const { day, calendarId, occurrenceId } = event;
      const occurrence = JSON.stringify([calendarId, occurrenceId]);

      return Message.SelectedDetails({ day, occurrence, trigger: timeGridOccurrenceKey(event) });
    },
    PressedDay: ({ day }) => Message.SelectedDetails({ day, trigger: targetKey(day) }),
    PressedSlot: ({ day, minutes }) =>
      Message.SelectedDetails({ day, trigger: targetKey(day, minutes) }),
    PressedOverflow: ({ day }) =>
      Message.SelectedDetails({ day, trigger: JSON.stringify([day, "overflow"]) }),
  });
}

/** Day and Week share a pager, independent range queries, and event details. */
export const CalendarTimeViewsNoDeps = Html.component({
  name: "CalendarTimeViews",
  props: TimeViewProps,
  model: Schema.Struct({ index: Schema.Int, selection: Schema.NullOr(Selection) }),
  message: Message,
  events: Events,
  restore: false,
  queries: {
    occurrences: {
      queryMany: ListEventOccurrences,
      args: ({ props }) => {
        const period = calendarPeriod(props.date, props.dayCount);

        const indices = [period.index - 1, period.index, period.index + 1].filter(
          (index) => index >= 0 && index <= period.max,
        );

        return indices.map((index) =>
          periodQuery(props, period.dateAt(index), period.daysAt(index)),
        );
      },
      restore: false,
      onChange: () => Message.ReceivedOccurrences(),
    },
  },
}).make({
  init: ({ props }) => ({
    index: calendarPeriod(props.date, props.dayCount).index,
    selection: null,
  }),
  subscriptions: ({ props }) => [
    Subscription.make(
      "calendar-time-period",
      calendarPeriod(props.date, props.dayCount).index,
      (index) => Stream.succeed(Message.ChangedPeriod({ index })),
    ),
  ],
  update: {
    ChangedPeriod: ($, { index }) =>
      index === $.model.index
        ? $.model
        : $.evolve({
            index,
            selection: retainedAfterZoneChange($.model.selection, $.props)
              ? $.model.selection
              : null,
          }),
    SelectedDetails: ($, { day, trigger, occurrence }) =>
      $.evolve({
        selection: {
          day,
          trigger,
          occurrence,
          timeZone: $.props.timeZone,
          pinnedDate: $.props.route.search.date,
          snapshot: findEvent(occurrence, $.props, $.queries.occurrences),
        },
      }),
    SelectedListedEvent: ($, { occurrence }) =>
      $.model.selection === null
        ? $.model
        : $.evolve({
            selection: {
              ...$.model.selection,
              occurrence,
              snapshot: findEvent(occurrence, $.props, $.queries.occurrences),
            },
          }).run(
            HtmlCommand.Focus.make({ ref: DetailClose, options: { preventScroll: true } }).pipe(
              Command.asNoop,
            ),
          ),
    ClosedDetails: ($) => $.evolve({ selection: null }),
    ClickedEditEvent: ($, target) =>
      $.evolve({ selection: null }).emit(Events.ClickedEditEvent(target)),
    ClickedRetry: ($) => $.emit(Events.ClickedRetry()),
    RequestedPeriod: ($, { index }) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);

      if (index < 0 || index > period.max || index === period.index) return $.model;

      return $.run(
        Router.patchSearch(
          AppRoute,
          $.props.route,
          { date: period.dateIn(index) },
          {
            history: "push",
          },
        ).pipe(Command.asNoop),
      );
    },
    RequestedWeek: ($, { request: { startDay, day, minutes } }) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const direction = startDay < period.dateAt(period.index) ? -1 : 1;
      const index = period.index + direction;

      if (index < 0 || index > period.max) return $.model;

      const dayOffset = Temporal.PlainDate.from(startDay).until(Temporal.PlainDate.from(day)).days;
      const date = period.dateAt(index, Math.min(dayOffset, period.daysAt(index) - 1));

      return $.run(
        Router.patchSearch(AppRoute, $.props.route, { date }, { history: "push" }).pipe(
          Command.map((outcome) =>
            outcome === "navigated"
              ? Message.NavigatedFromGrid({ day: date, ...(minutes !== undefined && { minutes }) })
              : Component.noop,
          ),
        ),
      );
    },
    NavigatedFromGrid: ($, { day, minutes }) =>
      $.props.date === day
        ? $.run(HtmlCommand.Focus.make({ ref: targetRef(day, minutes) }).pipe(Command.asNoop))
        : $.model,
    ReceivedOccurrences: ($) => {
      const selection = $.model.selection;

      if (selection?.occurrence === undefined || retainedAfterZoneChange(selection, $.props))
        return $.model;

      const period = calendarPeriod($.props.date, $.props.dayCount);
      const query = periodQuery($.props, period.dateAt(period.index), period.daysAt(period.index));
      const result = $.queries.occurrences.find(({ args }) => matchesQuery(args, query))?.result;

      return result !== undefined &&
        AsyncResult.isSuccess(result) &&
        !result.waiting &&
        !result.value.some((item) => calendarOccurrenceId(item) === selection.occurrence)
        ? $.evolve({ selection: null })
        : $.model;
    },
  },
  view: (h, model) => {
    const { date, dayCount, view, locale, timeZone, calendars, members } = h.props;
    const period = calendarPeriod(date, dayCount);
    const activeDay = period.dateAt(period.index);
    const preserved = retainedAfterZoneChange(model.selection, h.props);
    const selection = model.index === period.index || preserved ? model.selection : null;
    const triggerId = (startDay: string, key: string) => h.id(JSON.stringify([startDay, key]));
    const calendarsById = new Map(calendars.map((calendar) => [calendar.value.id, calendar]));
    const membersById = new Map(members.map((member) => [member.id, member]));

    const periodLabel = (index: number) =>
      calendarPeriodLabel(period.dateAt(index), period.daysAt(index), locale);

    const resultAt = (index: number) => {
      const query = periodQuery(h.props, period.dateAt(index), period.daysAt(index));

      return h.queries.occurrences.find(({ args }) => matchesQuery(args, query))?.result;
    };

    const itemsAt = (result: ReturnType<typeof resultAt>) =>
      result !== undefined && AsyncResult.isSuccess(result)
        ? result.value.filter(({ event }) => calendarsById.has(event.calendarId))
        : [];

    const activeResult = resultAt(period.index);
    const activeItems = itemsAt(activeResult);

    const event =
      selection?.occurrence === undefined
        ? undefined
        : (activeItems.find((item) => calendarOccurrenceId(item) === selection.occurrence) ??
          (preserved ? selection.snapshot : undefined));

    const calendar = event && calendarsById.get(event.event.calendarId);
    const travel = eventTravelEditor(h, event);
    const preparation = eventPreparationEditor(h, event, timeZone, members);
    const openerId = selection === null ? undefined : triggerId(activeDay, selection.trigger);

    const dayItems =
      selection === null
        ? []
        : occurrencesOnDay(
            activeItems,
            calendarDayRange(Temporal.PlainDate.from(selection.day), timeZone),
          );

    const details = event
      ? eventDetails(h, event, locale, timeZone, {
          calendarName: calendar?.value.name,
          owner: calendar?.ownerId == null ? calendar?.ownerId : membersById.get(calendar.ownerId),
        })
      : selection !== null && selection.occurrence === undefined
        ? dayDetails(
            h,
            calendarDateLabel(selection.day, locale),
            dayItems,
            dayItems.length === 0
              ? undefined
              : h.ul(
                  dayItems.map((item) => {
                    const id = calendarOccurrenceId(item);

                    return h.li.key(id).children(
                      h.button
                        .class("calendar-action")
                        .attr("type", "button")
                        .on("click", Message.SelectedListedEvent({ occurrence: id }))
                        .children(item.event.title.trim() || "Untitled event"),
                    );
                  }),
                ),
          )
        : null;

    const renderPeriod = (index: number) => {
      const startDay = period.dateAt(index);
      const active = index === period.index;
      const occurrences = active ? activeItems : itemsAt(resultAt(index));

      return TimeGrid(h, {
        key: startDay,
        props: {
          view,
          startDay,
          dayCount: period.daysAt(index),
          zone: timeZone,
          locale,
          pageNavigation: view === "week",
          ...(active && { selectedDay: selection?.day ?? date }),
          ...(active &&
            selection !== null &&
            event && {
              selectedOccurrence: {
                day: selection.day,
                calendarId: event.event.calendarId,
                occurrenceId: event.id,
              },
            }),
          occurrences: occurrences.map((occurrence) => {
            const colour = calendarsById.get(occurrence.event.calendarId)?.value.colour.trim();

            return colour && /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu.test(colour)
              ? { occurrence, colour }
              : { occurrence };
          }),
        },
        pagedSchedule: true,
        ...(active && { focusRef: targetRef }),
        detailTriggerId: (key) => triggerId(startDay, key),
        onEmit: (event) => (active ? selectDetails(event) : undefined),
      });
    };

    return h.div.class("calendar-time-views").children(
      CalendarPager(h, {
        key: "time-view-pager",
        index: period.index,
        min: 0,
        max: period.max,
        label: view === "week" ? "Browse weeks" : "Browse days",
        periodLabel: periodLabel(period.index),
        renderPeriod,
        onRequestPeriod: (index) => Message.RequestedPeriod({ index }),
      }),
      activeResult === undefined || !AsyncResult.isSuccess(activeResult)
        ? h.div
            .class("calendar-feedback")
            .children(
              activeResult !== undefined && AsyncResult.isFailure(activeResult)
                ? [
                    h.p.attr("role", "alert").children("Couldn’t load events for these dates."),
                    h.button
                      .class("calendar-action")
                      .attr("type", "button")
                      .on("click", Message.ClickedRetry())
                      .children("Try again"),
                  ]
                : h.p.attr("role", "status").children("Loading events…"),
            )
        : null,
      CalendarDetails(
        h,
        details,
        Message.ClosedDetails(),
        openerId,
        DetailClose,
        [
          event &&
            calendar?.source === "local" &&
            openerId !== undefined &&
            EditLocalEventAction(h, {
              props: { occurrence: event, calendar, timeZone, triggerId: openerId },
              onEmit: { ClickedEditEvent: Message.ClickedEditEvent },
            }),
          travel,
          preparation,
        ],
        travel !== undefined,
      ),
    );
  },
});
