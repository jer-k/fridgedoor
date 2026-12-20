import { ZoneReview } from "#domain/zone-review";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "#components/calendar-details";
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
import { Equal, Match, Predicate, Schema, Stream } from "effect";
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
import {
  canReschedule,
  ScheduleSelection,
  ScheduleTarget,
  scheduleTarget,
  gridTarget,
} from "./schedule-change.ts";
import { ScheduleReview } from "./schedule-review.ts";
import { OpenEventEditor } from "./event-draft.ts";
import { EditLocalEventAction } from "./event-editor.ts";
import { eventPreparationEditor } from "./event-preparation-editor.ts";
import { eventTravelEditor } from "./event-travel-editor.ts";
import {
  occurrenceDay,
  occurrenceDetailsStatus,
  scheduleStatus,
  settledOccurrences,
} from "./occurrence-details.ts";

export const compactCalendarMedia = "(width < 720px)";

const TimeViewProps = Schema.Struct({
  zoneReview: Schema.optional(ZoneReview),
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
  openerZone: Schema.String,
  pinnedDate: Schema.optional(CalendarDate),
  timeZone: Schema.String,
});

const Message = UiSchema.TaggedEnum({
  RequestedReview: {
    occurrence: Schema.String,
    trigger: Schema.String,
    target: Schema.optionalKey(ScheduleTarget),
    resize: Schema.Boolean,
  },
  ClosedReview: { changed: Schema.Boolean },
  SelectedDetails: SelectionFields.fields,
  SelectedListedEvent: { occurrence: Schema.String },
  ClosedDetails: {},
  ClickedEditEvent: OpenEventEditor.fields,
  ClickedRetry: {},
  RequestedPeriod: { index: Schema.Int },
  RequestedWeek: { request: TimeGridEvents.cases.RequestedWeek },
  NavigatedFromGrid: { day: CalendarDate, minutes: Schema.optionalKey(Schema.Int) },
  ReconciledDetails: {},
});

const Events = UiSchema.TaggedEnum({ ClickedRetry: {}, ClickedEditEvent: OpenEventEditor.fields });

const ActiveTarget = Renderer.ref<HTMLButtonElement>("CalendarTimeViewTarget");

const DetailClose = Renderer.ref<HTMLButtonElement>("CalendarTimeViewDetailClose");

const targetKey = (day: string, minutes?: number) =>
  JSON.stringify(minutes === undefined ? [day] : [day, minutes]);

const targetRef = (day: string, minutes?: number) => ActiveTarget.at(targetKey(day, minutes));

type OccurrenceReads = ReadonlyArray<{
  readonly args: OccurrenceQuery;
  readonly result: AsyncResult.AsyncResult<ReadonlyArray<Occurrence>, unknown>;
}>;

function periodResult(
  props: TimeViewProps,
  reads: OccurrenceReads,
  period: ReturnType<typeof calendarPeriod>,
  index: number,
) {
  const query = periodQuery(props, period.dateAt(index), period.daysAt(index));

  return reads.find(({ args }) => matchesQuery(args, query))?.result;
}

const TimeViewModel = Schema.Struct({
  index: Schema.Int,
  review: Schema.NullOr(
    Schema.Struct({
      ...ScheduleSelection.fields,
      zoneVersion: Schema.optional(Schema.Natural),
      trigger: Schema.String,
    }),
  ),
  selection: Schema.NullOr(Selection),
  engaged: Schema.NullOr(
    Schema.Struct({ day: CalendarDate, calendarId: Schema.String, occurrenceId: Schema.String }),
  ),
  returnFromReview: Schema.Boolean,
  returnToGrid: Schema.Boolean,
});

function reconciledTimeDetails(
  model: typeof TimeViewModel.Type,
  props: TimeViewProps,
  period: ReturnType<typeof calendarPeriod>,
  result: ReturnType<typeof periodResult>,
) {
  const { selection } = model;

  if (selection === null) return null;

  const changedZone = selection.timeZone !== props.timeZone;

  const retained =
    selection.snapshot !== undefined &&
    changedZone &&
    selection.pinnedDate === props.route.search.date;

  if (model.index !== period.index && !retained) return null;

  if (selection.occurrence === undefined)
    return changedZone ? { ...selection, timeZone: props.timeZone } : selection;

  if (changedZone && !retained) return null;

  if (!props.calendars.some(({ value }) => value.id === selection.snapshot?.event.calendarId))
    return null;

  const occurrences = settledOccurrences(result);

  if (occurrences === undefined) return selection;

  const snapshot = occurrences.find((item) => calendarOccurrenceId(item) === selection.occurrence);

  if (snapshot === undefined) return null;

  const days = Array.from({ length: period.daysAt(period.index) }, (_, offset) =>
    period.dateAt(period.index, offset),
  );

  const day = occurrenceDay(snapshot, days, selection.day, props.timeZone);

  if (day === undefined) return null;

  return {
    ...selection,
    day,
    trigger: day === selection.day ? selection.trigger : targetKey(day),
    snapshot,
    timeZone: props.timeZone,
  };
}

function selectDetails(event: typeof TimeGridEvents.Type) {
  return Match.valueTags(event, {
    RequestedOccurrenceResize: (source) =>
      Message.RequestedReview({
        occurrence: JSON.stringify([source.calendarId, source.occurrenceId]),
        trigger: timeGridOccurrenceKey(source) + ":resize",
        resize: true,
      }),
    RequestedOccurrenceChange: ({ source, change }) =>
      Message.RequestedReview({
        occurrence: JSON.stringify([source.calendarId, source.occurrenceId]),
        trigger: timeGridOccurrenceKey(source),
        resize: Predicate.isTagged(change, "ResizeTimed"),
        target: Predicate.isTagged(change, "MoveAllDay")
          ? { day: change.day, clock: "", resize: false }
          : gridTarget(change.day, change.minutes, Predicate.isTagged(change, "ResizeTimed")),
      }),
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
  model: TimeViewModel,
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
    },
  },
}).make({
  init: ({ props }) => ({
    index: calendarPeriod(props.date, props.dayCount).index,
    selection: null,
    review: null,
    engaged: null,
    returnFromReview: false,
    returnToGrid: false,
  }),
  subscriptions: ({ model, props, queries }) => {
    const period = calendarPeriod(props.date, props.dayCount);
    const result = periodResult(props, queries.occurrences, period, period.index);
    const selection = reconciledTimeDetails(model, props, period, result);

    return model.index === period.index && Equal.equals(model.selection, selection)
      ? []
      : [Subscription.make("time-view-details", Stream.succeed(Message.ReconciledDetails()))];
  },
  update: {
    RequestedReview: ($, { occurrence: id, target, trigger, resize }) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const result = periodResult($.props, $.queries.occurrences, period, period.index);

      const occurrence =
        result &&
        AsyncResult.getOrElse(result, () => []).find((item) => calendarOccurrenceId(item) === id);

      const calendar = $.props.calendars.find(
        (item) => item.value.id === occurrence?.event.calendarId,
      );

      if (
        !occurrence ||
        !calendar ||
        !canReschedule(calendar, occurrence) ||
        $.model.review !== null
      )
        return $.model;

      return $.evolve({
        selection: null,
        returnToGrid: false,
        review: {
          occurrence,
          trigger,
          calendar,
          zone: $.props.timeZone,
          zoneVersion: $.props.zoneReview?.version,
          target: target ?? scheduleTarget(occurrence, $.props.timeZone, resize),
        },
      });
    },
    ClosedReview: ($, { changed }) =>
      $.evolve({
        review: null,
        returnFromReview: true,
        returnToGrid: changed || $.model.review?.zone !== $.props.timeZone,
      }),
    ReconciledDetails: ($) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const result = periodResult($.props, $.queries.occurrences, period, period.index);
      const selection = reconciledTimeDetails($.model, $.props, period, result);

      return $.model.index === period.index && Equal.equals($.model.selection, selection)
        ? $.model
        : $.evolve({
            index: period.index,
            selection,
            returnToGrid:
              selection === null && ($.model.selection !== null || $.model.returnToGrid),
          });
    },
    SelectedDetails: ($, { day, trigger, occurrence }) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const result = periodResult($.props, $.queries.occurrences, period, period.index);

      const snapshot =
        result &&
        AsyncResult.getOrElse(result, () => []).find(
          (item) => calendarOccurrenceId(item) === occurrence,
        );

      if (occurrence !== undefined && snapshot === undefined) return $.model;

      return $.evolve({
        index: period.index,
        returnToGrid: false,
        returnFromReview: false,
        engaged: null,
        selection: {
          day,
          trigger,
          openerZone: $.props.timeZone,
          occurrence,
          timeZone: $.props.timeZone,
          pinnedDate: $.props.route.search.date,
          snapshot,
        },
      });
    },
    SelectedListedEvent: ($, { occurrence }) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const result = periodResult($.props, $.queries.occurrences, period, period.index);

      const snapshot =
        result &&
        AsyncResult.getOrElse(result, () => []).find(
          (item) => calendarOccurrenceId(item) === occurrence,
        );

      return $.model.selection === null || snapshot === undefined
        ? $.model
        : $.evolve({
            selection: {
              ...$.model.selection,
              occurrence,
              snapshot,
              timeZone: $.props.timeZone,
              pinnedDate: $.props.route.search.date,
            },
          }).run(
            HtmlCommand.Focus.make({ ref: DetailClose, options: { preventScroll: true } }).pipe(
              Command.asNoop,
            ),
          );
    },
    ClosedDetails: ($) => {
      const { selection } = $.model;
      const item = selection?.snapshot;

      return $.evolve({
        selection: null,
        engaged:
          selection && item
            ? { day: selection.day, calendarId: item.event.calendarId, occurrenceId: item.id }
            : null,
        returnToGrid:
          $.model.selection !== null && $.model.selection.openerZone !== $.props.timeZone,
      });
    },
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
  },
  view: (h, model) => {
    const { date, dayCount, view, locale, timeZone, calendars, members } = h.props;
    const period = calendarPeriod(date, dayCount);
    const activeDay = period.dateAt(period.index);
    const triggerId = (startDay: string, key: string) => h.id(JSON.stringify([startDay, key]));
    const calendarsById = new Map(calendars.map((calendar) => [calendar.value.id, calendar]));
    const membersById = new Map(members.map((member) => [member.id, member]));

    const periodLabel = (index: number) =>
      calendarPeriodLabel(period.dateAt(index), period.daysAt(index), locale);

    const resultAt = (index: number) => periodResult(h.props, h.queries.occurrences, period, index);

    const itemsAt = (result: ReturnType<typeof resultAt>) =>
      result !== undefined && AsyncResult.isSuccess(result)
        ? result.value.filter(({ event }) => calendarsById.has(event.calendarId))
        : [];

    const activeResult = resultAt(period.index);
    const activeItems = itemsAt(activeResult);

    const selection = reconciledTimeDetails(model, h.props, period, activeResult);
    const event = selection?.snapshot;
    const pending = selection !== null && selection.timeZone !== timeZone;

    const calendar = event && calendarsById.get(event.event.calendarId);
    const travel = eventTravelEditor(h, event, pending);

    const preparation = eventPreparationEditor(
      h,
      event,
      timeZone,
      members,
      pending,
      h.props.zoneReview,
    );

    const openerId = selection === null ? undefined : triggerId(activeDay, selection.trigger);

    const dayItems =
      selection === null
        ? []
        : occurrencesOnDay(
            activeItems,
            calendarDayRange(Temporal.PlainDate.from(selection.day), timeZone),
          );

    const details =
      selection && event
        ? eventDetails(h, event, locale, selection.timeZone, {
            calendarName: calendar?.value.name,
            owner:
              calendar?.ownerId == null ? calendar?.ownerId : membersById.get(calendar.ownerId),
          })
        : selection !== null && selection.occurrence === undefined
          ? (scheduleStatus(
              h,
              calendarDateLabel(selection.day, locale),
              activeResult,
              Message.ClickedRetry(),
            ) ??
            dayDetails(
              h,
              calendarDateLabel(selection.day, locale),
              dayItems,
              dayItems.length === 0
                ? undefined
                : h.ul(
                    dayItems.map((item) => {
                      const id = calendarOccurrenceId(item);

                      const owner = calendarsById.get(item.event.calendarId)?.ownerId;

                      const name =
                        owner == null
                          ? "Shared"
                          : (membersById.get(owner)?.name ?? "Unknown member");

                      const start = scheduleTarget(item, timeZone, false);
                      const end = scheduleTarget(item, timeZone, true);

                      const timing =
                        "startInstant" in item
                          ? (start.day === selection.day ? start.clock : "Continues") +
                            " – " +
                            (end.day === selection.day ? end.clock : "continues")
                          : "All day";

                      return h.li.key(id).children(
                        h.button
                          .class("calendar-action")
                          .attr("type", "button")
                          .on("click", Message.SelectedListedEvent({ occurrence: id }))
                          .children(
                            h.strong
                              .attr("dir", "auto")
                              .children(item.event.title.trim() || "Untitled event"),
                            h.span
                              .class("schedule-owner")
                              .children(timing + " · ", h.bdi.children(name)),
                          ),
                      );
                    }),
                  ),
            ))
          : null;

    const renderPeriod = (index: number) => {
      const startDay = period.dateAt(index);
      const active = index === period.index;
      const occurrences = active ? activeItems : itemsAt(resultAt(index));

      const editable = active
        ? occurrences.filter((item) =>
            canReschedule(calendarsById.get(item.event.calendarId), item),
          )
        : [];

      return TimeGrid(h, {
        key: startDay,
        props: {
          view,
          startDay,
          dayCount: period.daysAt(index),
          zone: timeZone,
          locale,
          pageNavigation: view === "week",
          ...(active && {
            editableOccurrenceIds: editable.map(calendarOccurrenceId),
            editableOccurrenceVersions: Object.fromEntries(
              editable.map((item) => [
                calendarOccurrenceId(item),
                JSON.stringify([
                  calendarsById.get(item.event.calendarId)?.version,
                  h.props.zoneReview?.version,
                ]),
              ]),
            ),
          }),
          ...(active && { selectedDay: selection?.day ?? date }),
          ...(active && !selection && model.engaged && { selectedOccurrence: model.engaged }),
          ...(active &&
            selection !== null &&
            !pending &&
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

    const review = model.review;
    const reviewId = h.id("calendar-schedule-review");
    const restoreFocus = model.returnToGrid || (model.selection !== null && selection === null);

    const root = h.div.class("calendar-time-views").attrs({
      role: "region",
      "aria-label": view === "week" ? "Calendar week" : "Calendar day",
      tabindex: "-1",
      "data-final-focus": restoreFocus
        ? model.returnFromReview
          ? reviewId
          : calendarDetailsId(h)
        : undefined,
    });

    return root.children(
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
      review !== null &&
        ScheduleReview(h, {
          props: {
            selection: review,
            zoneConfirmed: h.props.zoneReview?.confirmed ?? true,
            current:
              timeZone === review.zone &&
              review.zoneVersion === h.props.zoneReview?.version &&
              calendarsById.get(review.calendar.value.id)?.source === "local" &&
              calendarsById.get(review.calendar.value.id)?.ownerId === review.calendar.ownerId &&
              calendarsById.get(review.calendar.value.id)?.value.timeZone ===
                review.calendar.value.timeZone,
            triggerId: triggerId(activeDay, review.trigger),
            dialogId: reviewId,
            locale,
          },
          onEmit: { Closed: Message.ClosedReview, RequestedRetry: () => Message.ClickedRetry() },
        }),
      CalendarDetails(
        h,
        details,
        Message.ClosedDetails(),
        openerId,
        DetailClose,
        [
          event && pending && occurrenceDetailsStatus(h, activeResult, Message.ClickedRetry()),
          !pending &&
            event &&
            calendar?.source === "local" &&
            openerId !== undefined &&
            EditLocalEventAction(h, {
              props: { occurrence: event, calendar, timeZone, triggerId: openerId },
              onEmit: { ClickedEditEvent: Message.ClickedEditEvent },
            }),
          !pending &&
            event &&
            canReschedule(calendar, event) &&
            selection &&
            h.button
              .class("calendar-action")
              .attrs({ type: "button", "aria-haspopup": "dialog" })
              .on(
                "click",
                Message.RequestedReview({
                  occurrence: calendarOccurrenceId(event),
                  trigger: selection.trigger,
                  resize: false,
                }),
              )
              .children("startInstant" in event ? "Move or resize" : "Move event"),
          travel,
          preparation,
        ],
        travel !== undefined,
      ),
    );
  },
});
