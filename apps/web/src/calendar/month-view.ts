import {
  DepartureDrafts,
  beforeClosing,
  cleanDeparture,
  departureMessages,
  departureQuestion,
  hasDepartureDraft,
} from "./departure-drafts.ts";
import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { ZoneReview } from "#domain/zone-review";
import { SetPreparationCompletion } from "#components/preparation-items";
import { CalendarDetails, calendarDetailsId, eventDetails } from "#components/calendar-details";
import { CalendarPager } from "#components/calendar-pager";
import { Stack } from "#components/ui/stack";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { ListTaskOccurrences } from "#queries/task-board";
import type { VersionedTaskOccurrence } from "@fridgedoor/domain/tasks";
import { MonthGridEvents, calendarOccurrenceId, renderMonthGrid } from "#components/month-grid";
import { GetStoredEvent, ListEventOccurrences } from "#queries/calendar";
import { GetDeparturePreparation, ListPreparationChoices } from "#queries/departure-preparation";
import { GetEventTravel } from "#queries/travel";
import { monthWeeks } from "@fridgedoor/calendar/layout";
import { TimeZone, UtcDateTime, Occurrence } from "@fridgedoor/calendar/model";
import { monthAtPage, pageOfMonth, shiftMonth } from "@fridgedoor/calendar/paging";
import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import { Equal, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { CalendarApi, DeparturePreparationApi, TasksApi } from "../services/api.ts";
import { CalendarDate, firstCalendarDate, lastCalendarDate } from "#domain/day-range";
import { calendarFailure, calendarStatus } from "./calendar-status.ts";
import { OpenEventEditor } from "./event-draft.ts";
import { EditLocalEventAction } from "./event-editor.ts";
import {
  ChangeEventPreparation,
  eventPreparationEditor,
  RefreshEventPreparation,
} from "./event-preparation-editor.ts";
import { eventReminderExceptionEditorLayer } from "./event-reminder-exception-editor.ts";
import { eventTravelEditor, RefreshEventTravel, SaveEventTravel } from "./event-travel-editor.ts";
import {
  isFinalOccurrenceFailure,
  occurrenceDay,
  occurrenceDetailsStatus,
  settledOccurrences,
} from "./occurrence-details.ts";
import "./month-view.css";

const lastPage = pageOfMonth(firstCalendarDate, lastCalendarDate);

const isCalendarDate = Schema.is(CalendarDate);

/** Use the same month index and end-of-month clamping in the navigator and pager. */
export function calendarMonthPeriod(date: string) {
  const index = pageOfMonth(firstCalendarDate, date);

  return {
    index,
    max: lastPage,
    dateIn: (page: number) => shiftMonth(date, page - index),
  };
}

/** Name the given date's Gregorian month in the display locale. */
export function calendarMonthLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(Date.parse(date));
}

/** Calendar page inputs, with the parent supplying the current clock and roster. */
export const MonthViewProps = Schema.Struct({
  editorOpen: Schema.optional(Schema.Boolean),
  zoneReview: Schema.optional(ZoneReview),
  date: CalendarDate,
  now: UtcDateTime,
  timeZone: TimeZone,
  locale: Schema.String,
  member: Schema.optional(Id),
  members: Schema.Array(Member),
  calendars: Schema.Array(StoredCalendar),
  editable: Schema.optionalKey(Schema.Boolean),
  showChores: Schema.optionalKey(Schema.Boolean),
});

/** A controlled month change, or a request to show a date in Agenda. */
export const MonthViewEvents = UiSchema.TaggedEnum({
  RequestedMonthDate: { date: CalendarDate },
  RequestedDateAgenda: { date: CalendarDate },
  ClickedEditEvent: OpenEventEditor.fields,
});

const { day, calendarId, occurrenceId } = MonthGridEvents.cases.PressedOccurrence.fields;

const Selection = Schema.Struct({
  day,
  calendarId,
  occurrenceId,
  member: Schema.optional(Id),
  date: CalendarDate,
  timeZone: TimeZone,
  snapshot: Occurrence,
});

export const MonthViewMessage = UiSchema.TaggedEnum({
  PressedDay: { day },
  PressedOverflow: { day },
  PressedOccurrence: { day, calendarId, occurrenceId },
  RequestedMonth: { day, month: MonthGridEvents.cases.RequestedMonth.fields.month },
  Paged: { index: Schema.Int },
  ChangedDate: {},
  LeftMonthView: {},
  ...departureMessages,
  ClickedEditEvent: OpenEventEditor.fields,
  ReconciledDetails: {},
  ClickedRetry: {},
  RetriedChores: {},
});

const ActiveMonthDay = Renderer.ref<HTMLButtonElement>("ActiveMonthDay");

const hexColour = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu;

const WatchMonthFocus = Mount.makeStream("WatchMonthFocus", {}, (root: HTMLElement) =>
  Stream.fromEventListener<FocusEvent>(root.ownerDocument, "focusin", { capture: true }).pipe(
    Stream.filter((event) => !event.composedPath().includes(root)),
    Stream.take(1),
    Stream.as(MonthViewMessage.LeftMonthView()),
  ),
);

type Props = typeof MonthViewProps.Type;

/** Keep the preceding date's second interval when a fall-back crosses midnight. */
function exclusiveEnd(date: Temporal.PlainDate, timeZone: string) {
  const midnight = date.toPlainDateTime();
  const later = midnight.toZonedDateTime(timeZone, { disambiguation: "later" });

  return (later.toPlainDateTime().equals(midnight) ? later : date.toZonedDateTime(timeZone))
    .toInstant()
    .toString();
}

function occurrenceQuery({ date, timeZone, locale, member }: Props) {
  const weeks = monthWeeks(date.slice(0, 7), { locale });
  const first = weeks[0]?.[0] ?? date;
  const last = weeks.at(-1)?.at(-1) ?? date;
  const start = Temporal.PlainDate.from(first < firstCalendarDate ? firstCalendarDate : first);

  const end = Temporal.PlainDate.from(last > lastCalendarDate ? lastCalendarDate : last).add({
    days: 1,
  });

  return {
    from: start.toZonedDateTime(timeZone).toInstant().toString(),
    to: exclusiveEnd(end, timeZone),
    timeZone,
    ...(member !== undefined && { members: [member] }),
  };
}

/** Count each slot once on its due date, never on its carry-forward day. */
function monthChores(items: ReadonlyArray<VersionedTaskOccurrence>) {
  const byDay = new Map<string, { done: number; total: number }>();

  for (const item of items) {
    const progress = byDay.get(item.day) ?? { done: 0, total: 0 };
    progress.total += item.slots.length;
    progress.done += item.slots.filter((slot) => slot.status === "done").length;
    byDay.set(item.day, progress);
  }

  return byDay;
}

const RetryMonthChores = Command.make("calendar/RetryMonthChores", {}, () =>
  ListTaskOccurrences.invalidate(),
);

const RetryOccurrences = Command.make(
  "calendar/RetryMonthOccurrences",
  { args: ListEventOccurrences.args.fields },
  (query) => ListEventOccurrences.invalidate(query),
);

function visibleCalendars({ calendars, members, member }: Props) {
  const roster = new Set(members.map(({ id }) => id));

  return new Map(
    calendars
      .filter(({ ownerId }) =>
        member === undefined
          ? ownerId === null || roster.has(ownerId)
          : ownerId === member && roster.has(ownerId),
      )
      .map((calendar) => [calendar.value.id, calendar]),
  );
}

function reconciledMonthDetails(
  selected: typeof Selection.Type | null,
  props: Props,
  result: Parameters<typeof settledOccurrences>[0],
) {
  if (
    selected === null ||
    isFinalOccurrenceFailure(result) ||
    selected.member !== props.member ||
    !visibleCalendars(props).has(selected.calendarId)
  )
    return null;

  const { date, timeZone, locale } = props;

  if (selected.date !== date && selected.timeZone === timeZone) return null;

  const occurrences = settledOccurrences(result);

  if (occurrences === undefined) return selected;

  const snapshot = occurrences.find(
    ({ id, event }) => id === selected.occurrenceId && event.calendarId === selected.calendarId,
  );

  if (snapshot === undefined) return null;

  const days = monthWeeks(date.slice(0, 7), { locale }).flat().filter(isCalendarDate);
  const day = occurrenceDay(snapshot, days, selected.day, timeZone);

  return day === undefined ? null : { ...selected, day, date, timeZone, snapshot };
}

/** Mount with a stable key while its parent applies date and member changes. */
export const MonthViewNoDeps = Html.component({
  name: "MonthView",
  props: MonthViewProps,
  model: Schema.Struct({
    departure: DepartureDrafts,
    selected: Schema.NullOr(Selection),
    focus: Schema.NullOr(Schema.Struct({ from: CalendarDate, to: CalendarDate })),
    returnToMonth: Schema.Boolean,
  }),
  message: MonthViewMessage,
  events: MonthViewEvents,
  restore: false,
  queries: {
    chores: {
      query: ListTaskOccurrences,
      args: ({ props }) =>
        props.showChores === true
          ? {
              ...occurrenceQuery(props),
              projection: "calendar" as const,
              zoneVersion: props.zoneReview?.version,
            }
          : undefined,
      restore: false,
      dropPrevious: true,
    },
    occurrences: {
      query: ListEventOccurrences,
      args: ({ props }) => occurrenceQuery(props),
      restore: false,
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({ departure: cleanDeparture, selected: null, focus: null, returnToMonth: false }),
  update: {
    Paged: ($, { index }) => {
      const period = calendarMonthPeriod($.props.date);

      if (index < 0 || index > period.max || index === period.index) return $.model;

      return $.evolve({ focus: null, selected: null }).emit(
        MonthViewEvents.RequestedMonthDate({ date: period.dateIn(index) }),
      );
    },
    RequestedMonth: ($, { day }) =>
      isCalendarDate(day)
        ? $.evolve({ focus: { from: $.props.date, to: day } }).emit(
            MonthViewEvents.RequestedMonthDate({ date: day }),
          )
        : $.model,
    ChangedDate: ($) =>
      $.model.focus?.to === $.props.date
        ? $.evolve({ focus: null }).run(
            HtmlCommand.Focus.make({ ref: ActiveMonthDay }).pipe(Command.asNoop),
          )
        : $.evolve({ focus: null }),
    LeftMonthView: ($) => $.evolve({ focus: null }),
    PressedDay: ($, { day }) =>
      isCalendarDate(day) ? $.emit(MonthViewEvents.RequestedDateAgenda({ date: day })) : $.model,
    PressedOverflow: ($, { day }) =>
      isCalendarDate(day) ? $.emit(MonthViewEvents.RequestedDateAgenda({ date: day })) : $.model,
    PressedOccurrence: ($, { day, calendarId, occurrenceId }) => {
      const snapshot = AsyncResult.getOrElse($.queries.occurrences, () => []).find(
        ({ id, event }) => id === occurrenceId && event.calendarId === calendarId,
      );

      const { date, member, timeZone } = $.props;

      return snapshot === undefined
        ? $.model
        : $.evolve({
            departure: cleanDeparture,
            selected: { day, calendarId, occurrenceId, date, member, timeZone, snapshot },
            focus: null,
            returnToMonth: false,
          });
    },
    ChangedDeparture: ($, { editor, state }) =>
      $.evolve({ departure: { ...$.model.departure, [editor]: state } }),
    KeptDeparture: ($) => $.evolve({ departure: { ...$.model.departure, asking: false } }),
    ClosedDetails: ($, { discard }) => {
      const departure = beforeClosing($.model.departure, discard);

      if (departure !== null) return $.evolve({ departure });

      return $.evolve({
        departure: cleanDeparture,
        selected: null,
        returnToMonth: $.model.selected !== null && $.model.selected.timeZone !== $.props.timeZone,
      });
    },
    ClickedEditEvent: ($, target) =>
      $.evolve({ selected: hasDepartureDraft($.model.departure) ? $.model.selected : null }).emit(
        MonthViewEvents.ClickedEditEvent(target),
      ),
    ReconciledDetails: ($) => {
      const selected = reconciledMonthDetails($.model.selected, $.props, $.queries.occurrences);

      return Equal.equals(selected, $.model.selected)
        ? $.model
        : $.evolve({ selected, returnToMonth: selected === null });
    },
    RetriedChores: ($) =>
      $.queries.chores.waiting ? $.model : $.run(RetryMonthChores.make().pipe(Command.asNoop)),
    ClickedRetry: ($) =>
      $.run(RetryOccurrences.make(occurrenceQuery($.props)).pipe(Command.asNoop)),
  },
  subscriptions: ({ model, props, queries }) => {
    const { selected, focus } = model;
    const result = queries.occurrences;

    const reconciled = reconciledMonthDetails(selected, props, result);

    return [
      focus !== null &&
        focus.from !== props.date &&
        Subscription.make("changedDate", props.date, () =>
          Stream.make(MonthViewMessage.ChangedDate()),
        ),
      !Equal.equals(reconciled, selected) &&
        Subscription.make("month-details", Stream.succeed(MonthViewMessage.ReconciledDetails())),
    ];
  },
  view: (h, { departure, selected: storedSelection, focus, returnToMonth }) => {
    const { date, now, timeZone, locale, members } = h.props;
    const { index, max } = calendarMonthPeriod(date);
    const result = h.queries.occurrences;
    const calendars = visibleCalendars(h.props);
    const selected = reconciledMonthDetails(storedSelection, h.props, result);
    const pending = selected !== null && selected.timeZone !== timeZone;

    const read = presentRead(result);
    const chores = h.queries.chores;
    const shown = h.props.showChores ? shownReadValue(chores) : undefined;

    const progress = !h.props.showChores
      ? undefined
      : shown === undefined
        ? AsyncResult.isInitial(chores)
          ? ("loading" as const)
          : ("failed" as const)
        : monthChores(shown);

    const occurrences =
      shownReadValue(result)?.filter(({ event }) => calendars.has(event.calendarId)) ?? [];

    const calendar = selected === null ? undefined : calendars.get(selected.calendarId);
    const occurrence = selected?.snapshot;

    const suspended = pending || h.props.editorOpen === true;

    const travel = h.props.editable
      ? eventTravelEditor(h, occurrence, suspended, MonthViewMessage.ChangedDeparture)
      : undefined;

    const preparation = h.props.editable
      ? eventPreparationEditor(
          h,
          occurrence,
          timeZone,
          members,
          suspended,
          h.props.zoneReview,
          MonthViewMessage.ChangedDeparture,
        )
      : undefined;

    const detailTriggerId = (day: string, occurrenceId: string) =>
      h.id("month-event", JSON.stringify([day, occurrenceId]));

    const triggerId =
      occurrence && selected
        ? detailTriggerId(selected.day, calendarOccurrenceId(occurrence))
        : undefined;

    const details =
      selected && calendar
        ? eventDetails(h, selected.snapshot, locale, selected.timeZone, {
            calendarName: calendar.value.name,
            owner: members.find(({ id }) => id === calendar.ownerId) ?? null,
          })
        : null;

    const restoreFocus = returnToMonth || (storedSelection !== null && selected === null);

    const monthId = h.id("month-view");
    const choreFailure = AsyncResult.isFailure(chores);

    const root = h.div.class("calendar-month-view").attrs({
      id: monthId,
      role: "region",
      "aria-label": "Calendar month",
      tabindex: "-1",
      "data-final-focus": restoreFocus ? calendarDetailsId(h) : undefined,
    });

    return (focus === null ? root : root.onMount(WatchMonthFocus())).children(
      reportReadOutage(h, h.props.showChores ? [result, chores] : [result]),
      h.props.showChores &&
        h.div
          .onMount(
            KeepPanelFocus({
              controls: choreFailure ? ["retry"] : [],
              fallbackId: monthId,
            }),
          )
          .children(
            Alert(h, {
              tone: "warning",
              live: true,
              message: !choreFailure
                ? undefined
                : progress === "failed"
                  ? "Couldn’t load chore counts."
                  : "Showing saved chore counts.",
              action: Button(h, {
                label: "Retry chores",
                variant: "secondary",
                onPress: MonthViewMessage.RetriedChores(),
              }),
            }),
          ),
      Stack(h, {
        children: [
          CalendarPager(h, {
            key: "months",
            index,
            min: 0,
            max,
            label: "Month calendar",
            periodLabel: calendarMonthLabel(date, locale),
            onRequestPeriod: (index) => MonthViewMessage.Paged({ index }),
            renderPeriod: (page) => {
              const active = page === index;
              const displayMonth = monthAtPage(firstCalendarDate, page);

              return renderMonthGrid(h, {
                key: displayMonth,
                props: {
                  month: displayMonth,
                  zone: timeZone,
                  locale,
                  now,
                  showEventCounts: active && "value" in read,
                  occurrences: active
                    ? occurrences.map((occurrence) => {
                        const colour = calendars
                          .get(occurrence.event.calendarId)
                          ?.value.colour.trim();

                        return colour && hexColour.test(colour)
                          ? { occurrence, colour }
                          : { occurrence };
                      })
                    : [],
                  labels: {
                    overflowLabel: { one: "+{count} more event", other: "+{count} more events" },
                  },
                  ...(active && { selectedDay: date }),
                  ...(active && !pending && selected && { selectedOccurrence: selected }),
                },
                ...(active && {
                  dayFocus: { day: date, ref: ActiveMonthDay },
                  progress,
                  loadingEvents: AsyncResult.isInitial(result),
                  detailTriggerId,
                }),
                responsiveSchedule: true,
                onEmit: (event) => (active ? event : undefined),
              });
            },
          }),
          !h.props.showChores &&
            read.state !== "error" &&
            calendarStatus(h, AsyncResult.isInitial(result) ? "Loading events…" : "\u00a0"),
          read.state === "error" &&
            calendarFailure(
              h,
              "Couldn’t load events for this month.",
              MonthViewMessage.ClickedRetry(),
            ),
        ],
      }),
      CalendarDetails(h, details, MonthViewMessage.ClosedDetails({}), {
        triggerId,
        content: [
          occurrence &&
            pending &&
            occurrenceDetailsStatus(h, result, MonthViewMessage.ClickedRetry()),
          travel,
          preparation,
        ],
        discard: departureQuestion(
          departure,
          MonthViewMessage.KeptDeparture(),
          MonthViewMessage.ClosedDetails({ discard: true }),
        ),
        edit:
          !pending &&
          h.props.editable &&
          occurrence &&
          (calendar?.source === "local" || calendar?.googleWrites) &&
          triggerId !== undefined &&
          EditLocalEventAction(h, {
            props: { occurrence, calendar, timeZone, triggerId },
            onEmit: { ClickedEditEvent: MonthViewMessage.ClickedEditEvent },
          }),
        keepOpenOnOutsidePress: travel !== undefined,
      }),
    );
  },
});

/** Read-only month view with the HTTP occurrence query supplied. */
export const MonthView = MonthViewNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListEventOccurrences.layer,
      ListTaskOccurrences.layer,
      eventReminderExceptionEditorLayer,
      GetStoredEvent.layer,
      GetEventTravel.layer,
      RefreshEventTravel.layer,
      SaveEventTravel.layer,
      GetDeparturePreparation.layer,
      ListPreparationChoices.layer,
      ChangeEventPreparation.layer,
      SetPreparationCompletion.layer,
      RefreshEventPreparation.layer,
    ).pipe(Layer.provide([CalendarApi.layer, DeparturePreparationApi.layer, TasksApi.layer])),
  ),
);
