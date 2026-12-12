import { Agenda, agendaDetailTriggerId, AgendaEvents } from "#components/agenda";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "#components/calendar-details";
import { DateNavigator } from "#components/date-navigator";
import { MemberPicker } from "#components/member-picker";
import { ListCalendars, ListEventOccurrences } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { UtcDateTime, type Occurrence } from "@fridgedoor/calendar/model";
import { Id, Member, StoredCalendar } from "@fridgedoor/domain/calendar";
import { Effect, Equal, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { calendarClockMessageFields, visibleCalendarClock } from "../calendar/calendar-clock.ts";
import {
  CalendarDate,
  calendarDayRange,
  firstCalendarDate,
  lastCalendarDate,
  occurrencesOnDay,
} from "../calendar/day-range.ts";
import { JumpToDate } from "../calendar/jump-to-date.ts";
import { AppRoute } from "../routes.ts";
import { Api } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "../calendar/calendar.css";

const CalendarRoute = AppRoute.subset(["Calendar"]);

const { day } = AgendaEvents.cases.PressedDay.fields;

const { calendarId, occurrenceId } = AgendaEvents.cases.PressedOccurrence.fields;

const eventFields = { day, calendarId, occurrenceId };

const Selection = UiSchema.TaggedEnum({ Day: { day }, Event: eventFields });

const AgendaMessage = UiSchema.TaggedEnum({
  PressedDay: { day },
  PressedOccurrence: eventFields,
  LostDetails: { selection: Selection },
  ClosedDetails: {},
  ClickedRetry: {},
});

const PageMessage = UiSchema.TaggedEnum({
  ...calendarClockMessageFields,
  ReceivedHouseholdChange: {},
  ClickedRetry: {},
  PickedDate: { date: Schema.optional(CalendarDate) },
  PickedMember: { memberId: Schema.NullOr(Id) },
});

/** Refresh the agenda and the roster and calendar metadata it displays. */
export class RefreshCalendar extends Command.Service<RefreshCalendar>()(
  "calendar/RefreshCalendar",
  {
    invalidates: () => [ListCalendars, ListMembers, ListEventOccurrences],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

const matchesEvent = (occurrence: Occurrence, selected: typeof Selection.cases.Event.Type) =>
  occurrence.event.calendarId === selected.calendarId && occurrence.id === selected.occurrenceId;

const DayAgendaProps = Schema.Struct({
  date: CalendarDate,
  now: UtcDateTime,
  timeZone: Schema.String,
  locale: Schema.String,
  member: Schema.optional(Id),
  members: Schema.Array(Member),
  calendars: Schema.Array(StoredCalendar),
});

/** Use the same visible rows to render the agenda and decide whether details can stay open. */
function visibleDay(
  { date, timeZone, member, members, calendars }: typeof DayAgendaProps.Type,
  results: ReadonlyArray<Occurrence>,
) {
  const range = calendarDayRange(Temporal.PlainDate.from(date), timeZone);
  const membersById = new Map(members.map((member) => [member.id, member]));

  const visibleCalendars = calendars.filter(({ ownerId }) =>
    member === undefined ? ownerId === null || membersById.has(ownerId) : ownerId === member,
  );

  const calendarsById = new Map(visibleCalendars.map((calendar) => [calendar.value.id, calendar]));

  const occurrences = occurrencesOnDay(results, range).filter(({ event }) =>
    calendarsById.has(event.calendarId),
  );

  return { range, membersById, visibleCalendars, calendarsById, occurrences };
}

function visibleDetails(
  selection: typeof Selection.Type | null,
  date: string,
  occurrences: ReadonlyArray<Occurrence>,
) {
  if (selection === null || selection.day !== date) {
    return { selection: null, occurrence: undefined };
  }

  const occurrence = Selection.guards.Event(selection)
    ? occurrences.find((item) => matchesEvent(item, selection))
    : undefined;

  const available = Selection.guards.Day(selection)
    ? occurrences.length > 0
    : occurrence !== undefined;

  return { selection: available ? selection : null, occurrence };
}

const dateLabel = (date: string, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    dateStyle: "full",
    timeZone: "UTC",
  }).format(Date.parse(date));

function CalendarFeedback<M>(h: Html.H<M>, error: string | null, onRetry: M) {
  return h.div
    .class("calendar-feedback")
    .children(
      error === null
        ? h.p.attr("role", "status").children("Loading calendar…")
        : [
            h.p.attr("role", "alert").children(error),
            h.button
              .class("calendar-action")
              .attr("type", "button")
              .on("click", onRetry)
              .children("Try again"),
          ],
    );
}

/** Scope details and occurrence results to the active date and member. */
const DayAgenda = Html.component({
  name: "DayAgenda",
  props: DayAgendaProps,
  model: Schema.NullOr(Selection),
  message: AgendaMessage,
  restore: false,
  queries: {
    occurrences: {
      query: ListEventOccurrences,
      args: ({ props: { date, timeZone, member } }) => {
        const { query } = calendarDayRange(Temporal.PlainDate.from(date), timeZone);

        return member === undefined ? query : { ...query, members: [member] };
      },
      restore: false,
      dropPrevious: true,
    },
  },
}).make({
  init: () => null,
  update: {
    PressedDay: (_, event) => Selection.Day(event),
    PressedOccurrence: (_, event) => Selection.Event(event),
    LostDetails: ($, { selection }) => (Equal.equals($.model, selection) ? null : $.model),
    ClosedDetails: () => null,
    ClickedRetry: ($) => $.run(RefreshCalendar.make({})),
  },
  subscriptions: ({ model, props, queries: { occurrences: result } }) => {
    if (model === null) return [];

    const occurrences = AsyncResult.isSuccess(result)
      ? visibleDay(props, result.value).occurrences
      : [];

    return visibleDetails(model, props.date, occurrences).selection === null
      ? [
          Subscription.make("lost-agenda-details", JSON.stringify(model), () =>
            Stream.succeed(AgendaMessage.LostDetails({ selection: model })),
          ),
        ]
      : [];
  },
  view: (h, storedSelection) => {
    const { date, now, timeZone, locale, members } = h.props;
    const result = h.queries.occurrences;

    if (!AsyncResult.isSuccess(result)) {
      return CalendarFeedback(
        h,
        AsyncResult.isFailure(result) ? "Couldn’t load events for this date." : null,
        AgendaMessage.ClickedRetry(),
      );
    }

    const { range, membersById, visibleCalendars, calendarsById, occurrences } = visibleDay(
      h.props,
      result.value,
    );

    const { selection, occurrence } = visibleDetails(storedSelection, date, occurrences);
    const selected = selection?._tag === "Event" ? selection : undefined;

    const calendar = occurrence && calendarsById.get(occurrence.event.calendarId);
    const ownerId = calendar?.ownerId;
    const owner = ownerId == null ? ownerId : membersById.get(ownerId);

    const details = occurrence
      ? eventDetails(h, occurrence, locale, timeZone, { calendarName: calendar?.value.name, owner })
      : selection?._tag === "Day"
        ? dayDetails(h, dateLabel(date, locale), occurrences)
        : null;

    const detailTriggerId = (event: AgendaEvents) => agendaDetailTriggerId(h, event);

    const triggerId =
      selection === null
        ? undefined
        : Selection.match(selection, {
            Day: () => detailTriggerId(AgendaEvents.PressedDay({ day: date })),
            Event: (event) => detailTriggerId(AgendaEvents.PressedOccurrence(event)),
          });

    return h.div(
      Agenda(h, {
        props: {
          occurrences,
          calendars: visibleCalendars,
          members,
          range: range.dates,
          now,
          zone: timeZone,
          locale,
          ...(selected && { selectedOccurrence: selected }),
          ...(selection?._tag === "Day" && { selectedDay: date }),
        },
        onEmit: {
          PressedDay: AgendaMessage.PressedDay,
          PressedOccurrence: AgendaMessage.PressedOccurrence,
        },
        detailTriggerId,
        detailsPopup: { id: calendarDetailsId(h), triggerId },
      }),
      CalendarDetails(h, details, AgendaMessage.ClosedDetails(), triggerId),
    );
  },
});

/** Calendar route with query and household change services supplied by its caller. */
export const CalendarPageNoDeps = Html.component({
  name: "CalendarPage",
  props: Schema.Struct({ route: CalendarRoute }),
  model: Schema.Struct({
    timeZone: Schema.String,
    locale: Schema.String,
    visible: Schema.Boolean,
    now: Schema.NullOr(UtcDateTime),
  }),
  message: PageMessage,
  restore: false,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
  },
}).make({
  init: () => {
    const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();

    return { timeZone, locale, visible: false, now: null };
  },
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    SampledCalendarClock: ($, { now }) => $.evolve({ now, visible: true }),
    ReceivedHouseholdChange: ($) => $.run(RefreshCalendar.make({})),
    ClickedRetry: ($) => $.run(RefreshCalendar.make({})),
    PickedDate: ($, { date }) =>
      date === $.props.route.search.date
        ? $.model
        : $.run(
            Router.patchSearch(
              AppRoute,
              $.props.route,
              { date, calendarView: $.props.route.search.calendarView ?? "agenda" },
              {
                history: "push",
              },
            ).pipe(Command.asNoop),
          ),
    PickedMember: ($, { memberId }) =>
      $.run(
        Router.patchSearch(
          AppRoute,
          $.props.route,
          { member: memberId ?? undefined },
          {
            history: "push",
          },
        ).pipe(Command.asNoop),
      ),
  },
  subscriptions: ({ model }) => [
    visibleCalendarClock,
    model.visible &&
      Subscription.make(
        "household-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(PageMessage.ReceivedHouseholdChange())),
      ),
  ],
  head: () => [Head.title("Calendar · fridgedoor")],
  view: (h, { timeZone, locale, now }) => {
    const { date: requestedDate, member, density } = h.props.route.search;
    const { calendars, members } = h.queries;
    const roster = Option.getOrUndefined(AsyncResult.value(members));

    const today =
      now === null
        ? undefined
        : Temporal.Instant.from(now).toZonedDateTimeISO(timeZone).toPlainDate().toString();

    const date = requestedDate ?? today;

    const calendar = () => {
      if (AsyncResult.isFailure(calendars) || AsyncResult.isFailure(members)) {
        return CalendarFeedback(h, "Couldn’t load the calendar.", PageMessage.ClickedRetry());
      }

      if (
        roster === undefined ||
        !AsyncResult.isSuccess(calendars) ||
        now === null ||
        date === undefined
      ) {
        return CalendarFeedback(h, null, PageMessage.ClickedRetry());
      }

      if (member !== undefined && !roster.some(({ id }) => id === member)) {
        return h.p
          .class("calendar-feedback")
          .attr("role", "status")
          .children(
            "This person is no longer in the household. Choose Everyone or another person.",
          );
      }

      return DayAgenda(h, {
        key: JSON.stringify([date, member]),
        props: { date, now, timeZone, locale, member, members: roster, calendars: calendars.value },
      });
    };

    return h.section
      .class("calendar-page")
      .attr("data-density", density ?? "standard")
      .children(
        h.h1("Calendar"),
        date !== undefined &&
          today !== undefined &&
          now !== null &&
          DateNavigator(h, {
            label: dateLabel(date, locale),
            previousLabel: "Previous day",
            nextLabel: "Next day",
            previousDisabled: date <= firstCalendarDate,
            nextDisabled: date >= lastCalendarDate,
            todayDisabled: requestedDate === undefined,
            onPrevious: PageMessage.PickedDate({
              date:
                date <= firstCalendarDate
                  ? date
                  : Temporal.PlainDate.from(date).subtract({ days: 1 }).toString(),
            }),
            onNext: PageMessage.PickedDate({
              date:
                date >= lastCalendarDate
                  ? date
                  : Temporal.PlainDate.from(date).add({ days: 1 }).toString(),
            }),
            onToday: PageMessage.PickedDate({}),
            action: JumpToDate(h, {
              props: { date, now, timeZone, locale },
              onEmit: {
                PickedDate: ({ date: picked }) =>
                  PageMessage.PickedDate(picked === today ? {} : { date: picked }),
              },
            }),
          }),
        roster !== undefined &&
          MemberPicker(h, {
            props: { members: roster, value: member ?? null },
            onEmit: { PickedMember: PageMessage.PickedMember },
          }),
        calendar(),
      );
  },
});

/** Read-only Calendar with the household's live HTTP queries and change stream. */
export const CalendarPage = CalendarPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListCalendars.layer,
      ListMembers.layer,
      ListEventOccurrences.layer,
      HouseholdChanges.layer,
      RefreshCalendar.layer,
    ).pipe(Layer.provide(Api.layer)),
  ),
);
