import { CalendarDetails, eventDetails } from "#components/calendar-details";
import { CalendarPager } from "#components/calendar-pager";
import { MonthGridEvents, calendarOccurrenceId, renderMonthGrid } from "#components/month-grid";
import { ListEventOccurrences } from "#queries/calendar";
import { monthWeeks } from "@fridgedoor/calendar/layout";
import { TimeZone, UtcDateTime, type Occurrence } from "@fridgedoor/calendar/model";
import { monthAtPage, pageOfMonth, shiftMonth } from "@fridgedoor/calendar/paging";
import { Id, Member, StoredCalendar } from "@fridgedoor/domain/calendar";
import { Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Api } from "../services/api.ts";
import { CalendarDate, firstCalendarDate } from "./day-range.ts";
import "./month-view.css";

const lastMonthDate = "9998-12-31";

const lastPage = pageOfMonth(firstCalendarDate, lastMonthDate);

const MonthDate = CalendarDate.check(Schema.makeFilter((date) => date <= lastMonthDate));

const isMonthDate = Schema.is(MonthDate);

/** Calendar page inputs, with the parent supplying the current clock and roster. */
export const MonthViewProps = Schema.Struct({
  date: MonthDate,
  now: UtcDateTime,
  timeZone: TimeZone,
  locale: Schema.String,
  member: Schema.optional(Id),
  members: Schema.Array(Member),
  calendars: Schema.Array(StoredCalendar),
});

/** A controlled month change, or a request to show a date in Agenda. */
export const MonthViewEvents = UiSchema.TaggedEnum({
  RequestedMonthDate: { date: MonthDate },
  RequestedDateAgenda: { date: MonthDate },
});

const { day, calendarId, occurrenceId } = MonthGridEvents.cases.PressedOccurrence.fields;

const Selection = Schema.Struct({ day, calendarId, occurrenceId, scope: Schema.String });

const MonthViewMessage = UiSchema.TaggedEnum({
  PressedDay: { day },
  PressedOverflow: { day },
  PressedOccurrence: { day, calendarId, occurrenceId },
  RequestedMonth: { day, month: MonthGridEvents.cases.RequestedMonth.fields.month },
  Paged: { index: Schema.Int },
  ChangedDate: {},
  LeftMonthView: {},
  ClosedDetails: {},
  LostSelection: {},
  ClickedRetry: {},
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
  const end = Temporal.PlainDate.from(last > lastMonthDate ? lastMonthDate : last).add({ days: 1 });

  return {
    from: start.toZonedDateTime(timeZone).toInstant().toString(),
    to: exclusiveEnd(end, timeZone),
    timeZone,
    ...(member !== undefined && { members: [member] }),
  };
}

const RetryOccurrences = Command.make(
  "calendar/RetryMonthOccurrences",
  { args: ListEventOccurrences.args.fields },
  (query) => ListEventOccurrences.invalidate(query),
);

const selectionScope = ({ date, timeZone, locale, member }: Props) =>
  JSON.stringify([date, timeZone, locale, member]);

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

function selectedOccurrence(
  selected: typeof Selection.Type | null,
  props: Props,
  occurrences: ReadonlyArray<Occurrence>,
) {
  if (selected === null || selected.scope !== selectionScope(props)) return undefined;

  return occurrences.find(
    ({ id, event }) => id === selected.occurrenceId && event.calendarId === selected.calendarId,
  );
}

/** Mount with a stable key while its parent applies date and member changes. */
export const MonthViewNoDeps = Html.component({
  name: "MonthView",
  props: MonthViewProps,
  model: Schema.Struct({
    selected: Schema.NullOr(Selection),
    focus: Schema.NullOr(Schema.Struct({ from: MonthDate, to: MonthDate })),
  }),
  message: MonthViewMessage,
  events: MonthViewEvents,
  restore: false,
  queries: {
    occurrences: {
      query: ListEventOccurrences,
      args: ({ props }) => occurrenceQuery(props),
      restore: false,
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({ selected: null, focus: null }),
  update: {
    Paged: ($, { index }) => {
      if (index < 0 || index > lastPage) return $.model;

      const date = shiftMonth($.props.date, index - pageOfMonth(firstCalendarDate, $.props.date));

      return $.evolve({ focus: null }).emit(MonthViewEvents.RequestedMonthDate({ date }));
    },
    RequestedMonth: ($, { day }) =>
      isMonthDate(day)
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
      isMonthDate(day) ? $.emit(MonthViewEvents.RequestedDateAgenda({ date: day })) : $.model,
    PressedOverflow: ($, { day }) =>
      isMonthDate(day) ? $.emit(MonthViewEvents.RequestedDateAgenda({ date: day })) : $.model,
    PressedOccurrence: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({
        selected: { day, calendarId, occurrenceId, scope: selectionScope($.props) },
        focus: null,
      }),
    ClosedDetails: ($) => $.evolve({ selected: null }),
    LostSelection: ($) => $.evolve({ selected: null }),
    ClickedRetry: ($) =>
      $.run(RetryOccurrences.make(occurrenceQuery($.props)).pipe(Command.asNoop)),
  },
  subscriptions: ({ model, props, queries }) => {
    const { selected, focus } = model;
    const result = queries.occurrences;

    const selectionLost =
      selected !== null &&
      (selected.scope !== selectionScope(props) ||
        !visibleCalendars(props).has(selected.calendarId) ||
        !selectedOccurrence(selected, props, AsyncResult.isSuccess(result) ? result.value : []));

    return [
      focus !== null &&
        focus.from !== props.date &&
        Subscription.make("changedDate", props.date, () =>
          Stream.make(MonthViewMessage.ChangedDate()),
        ),
      selectionLost &&
        Subscription.make("lostSelection", Stream.make(MonthViewMessage.LostSelection())),
    ];
  },
  view: (h, { selected, focus }) => {
    const { date, now, timeZone, locale, members } = h.props;
    const month = date.slice(0, 7);
    const index = pageOfMonth(firstCalendarDate, month);

    const periodLabel = new Intl.DateTimeFormat(locale, {
      calendar: "gregory",
      timeZone: "UTC",
      month: "long",
      year: "numeric",
    }).format(Date.parse(`${month}-01`));

    const result = h.queries.occurrences;
    const calendars = visibleCalendars(h.props);

    const occurrences = AsyncResult.isSuccess(result)
      ? result.value.filter(({ event }) => calendars.has(event.calendarId))
      : [];

    const calendar = selected === null ? undefined : calendars.get(selected.calendarId);
    const occurrence = selectedOccurrence(selected, h.props, occurrences);

    const detailTriggerId = (day: string, occurrenceId: string) =>
      h.id("month-event", JSON.stringify([day, occurrenceId]));

    const details =
      occurrence && calendar
        ? eventDetails(h, occurrence, locale, timeZone, {
            calendarName: calendar.value.name,
            owner: members.find(({ id }) => id === calendar.ownerId) ?? null,
          })
        : null;

    const root = h.div.class("calendar-month-view");

    return (focus === null ? root : root.onMount(WatchMonthFocus())).children(
      CalendarPager(h, {
        key: "months",
        index,
        min: 0,
        max: lastPage,
        label: "Month calendar",
        periodLabel,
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
              occurrences: active
                ? occurrences.map((occurrence) => {
                    const colour = calendars.get(occurrence.event.calendarId)?.value.colour.trim();

                    return colour && hexColour.test(colour)
                      ? { occurrence, colour }
                      : { occurrence };
                  })
                : [],
              labels: { overflow: "+{count}" },
              ...(active && { selectedDay: date }),
              ...(active && occurrence && selected && { selectedOccurrence: selected }),
            },
            ...(active && {
              dayFocus: { day: date, ref: ActiveMonthDay },
              detailTriggerId,
              eventChips: true,
            }),
            onEmit: (event) => (active ? event : undefined),
          });
        },
      }),
      AsyncResult.isInitial(result) &&
        h.p.class("calendar-month-status").attr("role", "status").children("Loading events…"),
      AsyncResult.isFailure(result) &&
        h.div
          .class("calendar-month-status")
          .children(
            h.p.attr("role", "alert").children("Couldn’t load events for this month."),
            h.button
              .class("calendar-action")
              .attr("type", "button")
              .on("click", MonthViewMessage.ClickedRetry())
              .children("Try again"),
          ),
      CalendarDetails(
        h,
        details,
        MonthViewMessage.ClosedDetails(),
        occurrence && selected
          ? detailTriggerId(selected.day, calendarOccurrenceId(occurrence))
          : undefined,
      ),
    );
  },
});

/** Read-only month view with the HTTP occurrence query supplied. */
export const MonthView = MonthViewNoDeps.pipe(
  Component.provide(ListEventOccurrences.layer.pipe(Layer.provide(Api.layer))),
);
