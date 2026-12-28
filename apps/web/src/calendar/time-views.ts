import {
  DepartureDrafts,
  beforeClosing,
  cleanDeparture,
  departureMessages,
  departureQuestion,
  hasDepartureDraft,
} from "./departure-drafts.ts";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Button } from "#components/ui/button";
import { ListTaskOccurrences } from "#queries/task-board";
import { scheduledChoreQuery } from "./chore-period.ts";
import { timedChorePoints } from "./chore-rows.ts";
import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { ZoneReview } from "#domain/zone-review";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "#components/calendar-details";
import { List, ListRow } from "#components/ui/list-row";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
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
import { calendarFailure, calendarStatus } from "./calendar-status.ts";
import { OpenEventEditor } from "./event-draft.ts";
import { EditLocalEventAction } from "./event-editor.ts";
import { eventPreparationEditor } from "./event-preparation-editor.ts";
import { eventTravelEditor } from "./event-travel-editor.ts";
import {
  isFinalOccurrenceFailure,
  occurrenceDay,
  occurrenceDetailsStatus,
  scheduleStatus,
  settledOccurrences,
} from "./occurrence-details.ts";

export const compactCalendarMedia = "(width < 720px)";

const TimeViewProps = Schema.Struct({
  reviewId: Schema.optional(Schema.String),
  choresExpanded: Schema.optional(Schema.Boolean),
  editorOpen: Schema.optional(Schema.Boolean),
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
  retargetFocus: Schema.optional(Schema.Boolean),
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
    source: Schema.optionalKey(Schema.Struct({ day: CalendarDate, key: Schema.String })),
    target: Schema.optionalKey(ScheduleTarget),
    resize: Schema.Boolean,
  },
  SelectedDetails: SelectionFields.fields,
  SelectedListedEvent: { occurrence: Schema.String },
  ...departureMessages,
  ClickedEditEvent: OpenEventEditor.fields,
  ClickedRetry: {},
  ToggledChoreList: {},
  RequestedPeriod: { index: Schema.Int },
  RequestedWeek: { request: TimeGridEvents.cases.RequestedWeek },
  NavigatedFromGrid: { day: CalendarDate, minutes: Schema.optionalKey(Schema.Int) },
  ReconciledDetails: {},
});

export const OpenScheduleReview = Schema.Struct({
  ...ScheduleSelection.fields,
  zoneVersion: Schema.optional(Schema.Natural),
  triggerId: Schema.String,
  dayCount: Schema.Int,
});

const Events = UiSchema.TaggedEnum({
  OpenedReview: OpenScheduleReview.fields,
  ClickedRetry: {},
  ToggledChoreList: {},
  ClickedEditEvent: OpenEventEditor.fields,
});

const ActiveTarget = Renderer.ref<HTMLButtonElement>("CalendarTimeViewTarget");

const DetailClose = Renderer.ref<HTMLButtonElement>("CalendarTimeViewDetailClose");

const rightToLeftName =
  /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Nko}\p{Script=Syriac}\p{Script=Thaana}]/u;

/**
 * A row's detail is one plain string that follows the title's writing direction. Isolate the time
 * left to right, and the name in its own direction as `bdi` does, so a right-to-left title
 * neither reverses a time range nor reorders a name. The leading mark sets the line's own
 * direction: words such as "Continues" read left to right, and a line of clock times takes the
 * name's, whatever letters the locale writes AM and PM with.
 */
const rowDetail = (timing: string, name: string, clocksOnly: boolean) =>
  `${clocksOnly && rightToLeftName.test(name) ? "\u200F" : "\u200E"}\u2066${timing}\u2069 \u00B7 \u2068${name}\u2069`;

/** Write instants as the rest of Calendar does, with no line break inside a time. */
function rowClock(locale: string, timeZone: string) {
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });

  return (instant: string) => clock.format(Date.parse(instant)).replace(/\s/gu, "\u00a0");
}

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
  departure: DepartureDrafts,
  selection: Schema.NullOr(Selection),
  engaged: Schema.NullOr(
    Schema.Struct({ day: CalendarDate, calendarId: Schema.String, occurrenceId: Schema.String }),
  ),
  closingFocus: Schema.NullOr(
    Schema.Struct({
      day: CalendarDate,
      key: Schema.String,
      review: Schema.Boolean,
      handle: Schema.Boolean,
    }),
  ),
  returnToGrid: Schema.Boolean,
});

function detailFocusTarget(selection: typeof Selection.Type | null, zone: string, review = false) {
  return selection?.retargetFocus === true && selection.openerZone === zone
    ? { day: selection.day, key: selection.trigger, review, handle: false }
    : null;
}

function reconciledTimeDetails(
  model: typeof TimeViewModel.Type,
  props: TimeViewProps,
  period: ReturnType<typeof calendarPeriod>,
  result: ReturnType<typeof periodResult>,
) {
  const { selection } = model;

  if (selection === null || isFinalOccurrenceFailure(result)) return null;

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
    retargetFocus: day === selection.day ? selection.retargetFocus : undefined,
    snapshot,
    timeZone: props.timeZone,
  };
}

function selectDetails(event: typeof TimeGridEvents.Type, opener: (key: string) => string) {
  return Match.valueTags(event, {
    RequestedOccurrenceResize: (source) =>
      Message.RequestedReview({
        occurrence: JSON.stringify([source.calendarId, source.occurrenceId]),
        trigger: opener(timeGridOccurrenceKey(source)),
        source: { day: source.day, key: timeGridOccurrenceKey(source) },
        resize: true,
      }),
    RequestedOccurrenceChange: ({ source, change }) =>
      Message.RequestedReview({
        occurrence: JSON.stringify([source.calendarId, source.occurrenceId]),
        trigger: opener(timeGridOccurrenceKey(source)),
        source: { day: source.day, key: timeGridOccurrenceKey(source) },
        resize: Predicate.isTagged(change, "ResizeTimed"),
        target: Predicate.isTagged(change, "MoveAllDay")
          ? { day: change.day, clock: "", resize: false }
          : gridTarget(change.day, change.minutes, Predicate.isTagged(change, "ResizeTimed")),
      }),
    RequestedWeek: (request) => Message.RequestedWeek({ request }),
    PressedOccurrence: (event) => {
      const { day, calendarId, occurrenceId } = event;
      const occurrence = JSON.stringify([calendarId, occurrenceId]);

      return Message.SelectedDetails({
        day,
        occurrence,
        trigger: timeGridOccurrenceKey(event),
        retargetFocus: true,
      });
    },
    PressedDay: ({ day, groupKey }) =>
      Message.SelectedDetails({
        day,
        trigger: groupKey ?? targetKey(day),
        retargetFocus: groupKey !== undefined,
      }),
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
    chores: {
      query: ListTaskOccurrences,
      restore: false,
      dropPrevious: true,
      args: ({ props }) =>
        props.route.search.chores === "show"
          ? scheduledChoreQuery({ ...props, member: props.route.search.member })
          : undefined,
    },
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
    departure: cleanDeparture,
    selection: null,
    engaged: null,
    closingFocus: null,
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
    RequestedReview: ($, { occurrence: id, target, trigger, resize, source }) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const result = periodResult($.props, $.queries.occurrences, period, period.index);

      const occurrence =
        result &&
        AsyncResult.getOrElse(result, () => []).find((item) => calendarOccurrenceId(item) === id);

      const calendar = $.props.calendars.find(
        (item) => item.value.id === occurrence?.event.calendarId,
      );

      if (!occurrence || !calendar || !canReschedule(calendar, occurrence)) return $.model;

      return $.evolve({
        selection: hasDepartureDraft($.model.departure) ? $.model.selection : null,
        engaged:
          source && resize
            ? {
                day: source.day,
                calendarId: occurrence.event.calendarId,
                occurrenceId: occurrence.id,
              }
            : null,
        closingFocus: source
          ? { ...source, review: true, handle: resize }
          : detailFocusTarget($.model.selection, $.props.timeZone, true),
        returnToGrid: false,
      }).emit(
        Events.OpenedReview({
          occurrence,
          triggerId: trigger,
          calendar,
          dayCount: $.props.dayCount,
          zone: $.props.timeZone,
          zoneVersion: $.props.zoneReview?.version,
          target: target ?? scheduleTarget(occurrence, $.props.timeZone, resize),
        }),
      );
    },
    ReconciledDetails: ($) => {
      const period = calendarPeriod($.props.date, $.props.dayCount);
      const result = periodResult($.props, $.queries.occurrences, period, period.index);
      const selection = reconciledTimeDetails($.model, $.props, period, result);

      const closingFocus =
        selection === null && $.model.index === period.index
          ? detailFocusTarget($.model.selection, $.props.timeZone)
          : null;

      return $.model.index === period.index && Equal.equals($.model.selection, selection)
        ? $.model
        : $.evolve({
            index: period.index,
            selection,
            closingFocus,
            returnToGrid:
              selection === null &&
              closingFocus === null &&
              ($.model.selection !== null || $.model.returnToGrid),
          });
    },
    SelectedDetails: ($, { day, trigger, retargetFocus, occurrence }) => {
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
        closingFocus: null,
        returnToGrid: false,
        engaged: null,
        departure: cleanDeparture,
        selection: {
          day,
          trigger,
          retargetFocus,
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
            departure: cleanDeparture,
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
    ChangedDeparture: ($, { editor, state }) =>
      $.evolve({ departure: { ...$.model.departure, [editor]: state } }),
    KeptDeparture: ($) => $.evolve({ departure: { ...$.model.departure, asking: false } }),
    ClosedDetails: ($, { discard }) => {
      const departure = beforeClosing($.model.departure, discard);

      if (departure !== null) return $.evolve({ departure });

      const { selection } = $.model;
      const item = selection?.snapshot;

      const returnToGrid = selection !== null && selection.openerZone !== $.props.timeZone;

      return $.evolve({
        departure: cleanDeparture,
        selection: null,
        engaged:
          selection && item
            ? { day: selection.day, calendarId: item.event.calendarId, occurrenceId: item.id }
            : null,
        closingFocus: detailFocusTarget(selection, $.props.timeZone),
        returnToGrid,
      });
    },
    ClickedEditEvent: ($, target) =>
      $.evolve({ selection: hasDepartureDraft($.model.departure) ? $.model.selection : null }).emit(
        Events.ClickedEditEvent(target),
      ),
    ClickedRetry: ($) => $.emit(Events.ClickedRetry()),
    ToggledChoreList: ($) => $.emit(Events.ToggledChoreList()),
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
      result === undefined
        ? []
        : (shownReadValue(result) ?? []).filter(({ event }) => calendarsById.has(event.calendarId));

    const activeResult = resultAt(period.index);
    const activeItems = itemsAt(activeResult);
    const activeRead = activeResult === undefined ? undefined : presentRead(activeResult);

    const selection = reconciledTimeDetails(model, h.props, period, activeResult);
    const event = selection?.snapshot;
    const pending = selection !== null && selection.timeZone !== timeZone;

    const calendar = event && calendarsById.get(event.event.calendarId);
    const suspended = pending || h.props.editorOpen === true;
    const travel = eventTravelEditor(h, event, suspended, Message.ChangedDeparture);

    const preparation = eventPreparationEditor(
      h,
      event,
      timeZone,
      members,
      suspended,
      h.props.zoneReview,
      Message.ChangedDeparture,
    );

    const openerId = selection === null ? undefined : triggerId(activeDay, selection.trigger);

    const focusTarget =
      model.returnToGrid || model.index !== period.index
        ? null
        : (detailFocusTarget(selection ?? model.selection, timeZone) ?? model.closingFocus);

    const focusDialog = focusTarget?.review ? h.props.reviewId : calendarDetailsId(h);

    const dayItems =
      selection === null
        ? []
        : occurrencesOnDay(
            activeItems,
            calendarDayRange(Temporal.PlainDate.from(selection.day), timeZone),
          );

    const clock = rowClock(locale, timeZone);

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
                : List(h, {
                    children: dayItems.map((item) => {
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
                          ? (start.day === selection.day ? clock(item.startInstant) : "Continues") +
                            " – " +
                            (end.day === selection.day ? clock(item.endInstant) : "continues")
                          : "All day";

                      return ListRow(h, {
                        key: id,
                        title: item.event.title.trim() || "Untitled event",
                        detail: rowDetail(
                          timing,
                          name,
                          "startInstant" in item &&
                            start.day === selection.day &&
                            end.day === selection.day,
                        ),
                        onPress: Message.SelectedListedEvent({ occurrence: id }),
                      });
                    }),
                  }),
            ))
          : null;

    const chores = shownReadValue(h.queries.chores);
    const points = timedChorePoints(chores ?? [], timeZone, members);
    const count = chores?.reduce((total, item) => total + item.slots.length, 0);
    const choreLabel = count === undefined ? "Chores" : count === 1 ? "1 chore" : count + " chores";
    const showList = h.props.choresExpanded === true;

    const choreButton =
      h.props.route.search.chores === "show"
        ? Row(h, {
            gap: "small",
            children: [
              h.span.class("calendar-chore-symbol").attr("aria-hidden", "true"),
              Button(h, {
                key: "chore-list",
                id: "calendar-show-list",
                label: choreLabel,
                accessibleLabel:
                  (showList ? "Hide " : "Open ") + choreLabel + " for " + periodLabel(period.index),
                expanded: showList,
                controls: showList ? "calendar-chores-panel" : undefined,
                variant: "secondary",
                onPress: Message.ToggledChoreList(),
              }),
            ],
          })
        : undefined;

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
        points: active ? points : undefined,
        toolbarAction: active ? choreButton : undefined,
        ...(active && { focusRef: targetRef }),
        ...(active &&
          focusTarget !== null &&
          focusDialog !== undefined && {
            detailsFinalFocus: {
              day: focusTarget.day,
              key: focusTarget.key,
              handle: focusTarget.handle,
              dialogId: focusDialog,
            },
          }),
        detailTriggerId: (key) => triggerId(startDay, key),
        onEmit: (event) =>
          active ? selectDetails(event, (key) => triggerId(startDay, key)) : undefined,
      });
    };

    const restoreFocus =
      model.returnToGrid ||
      (model.selection !== null && selection === null && focusTarget === null);

    const root = h.div.class("calendar-time-views").attrs({
      role: "region",
      "aria-label": view === "week" ? "Calendar week" : "Calendar day",
      tabindex: "-1",
      "data-final-focus": restoreFocus ? calendarDetailsId(h) : undefined,
    });

    const schedule =
      choreButton === undefined
        ? root
        : root.onMount(
            KeepPanelFocus({
              controls: Array.from(
                points,
                ([day, times]) => day + "-" + Array.from(times.keys()).join(","),
              ),
              fallbackId: "calendar-show-list",
            }),
          );

    return schedule.children(
      activeResult !== undefined && reportReadOutage(h, [activeResult]),
      Stack(h, {
        children: [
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
          (activeRead === undefined || !("value" in activeRead)) &&
          activeResult !== undefined &&
          AsyncResult.isFailure(activeResult)
            ? calendarFailure(h, "Couldn’t load events for these dates.", Message.ClickedRetry())
            : calendarStatus(
                h,
                activeRead === undefined || !("value" in activeRead) ? "Loading events…" : "\u00a0",
              ),
        ],
      }),
      CalendarDetails(h, details, Message.ClosedDetails({}), {
        triggerId: openerId,
        closeRef: DetailClose,
        content: [
          event && pending && occurrenceDetailsStatus(h, activeResult, Message.ClickedRetry()),
          !pending &&
            event &&
            canReschedule(calendar, event) &&
            selection &&
            Row(h, {
              children: [
                Button(h, {
                  label: "startInstant" in event ? "Move or resize" : "Move event",
                  opensDialog: true,
                  onPress: Message.RequestedReview({
                    occurrence: calendarOccurrenceId(event),
                    trigger: triggerId(activeDay, selection.trigger),
                    resize: false,
                  }),
                }),
              ],
            }),
          travel,
          preparation,
        ],
        discard: departureQuestion(
          model.departure,
          Message.KeptDeparture(),
          Message.ClosedDetails({ discard: true }),
        ),
        edit:
          !pending &&
          event &&
          (calendar?.source === "local" || calendar?.googleWrites) &&
          openerId !== undefined &&
          EditLocalEventAction(h, {
            props: { occurrence: event, calendar, timeZone, triggerId: openerId },
            onEmit: { ClickedEditEvent: Message.ClickedEditEvent },
          }),
        keepOpenOnOutsidePress: travel !== undefined,
      }),
    );
  },
});
