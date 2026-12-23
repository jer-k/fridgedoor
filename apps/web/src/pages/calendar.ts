import { KeepPanelFocus } from "#components/keep-panel-focus";
import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { eventReminderExceptionEditorLayer } from "../calendar/event-reminder-exception-editor.ts";
import { readWaiting } from "#queries/retry-failed-read";
import { ScheduleReview, SaveScheduleChange } from "../calendar/schedule-review.ts";
import { ZoneReview } from "#domain/zone-review";
import { SetPreparationCompletion } from "#components/preparation-items";
import { Agenda, agendaDetailTriggerId, AgendaEvents } from "#components/agenda";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "#components/calendar-details";
import { DateNavigator } from "#components/date-navigator";
import { CalendarChoresNoDeps, WriteCalendarChore } from "../calendar/calendar-chores.ts";
import { GuardCompletionPress } from "../tasks/completion-press.ts";
import { Button } from "#components/ui/button";
import { Field } from "#components/ui/field";
import { Switch } from "#components/ui/switch";
import { ListTaskOccurrences } from "#queries/task-board";
import { MemberPicker } from "#components/member-picker";
import { ViewSwitcher } from "#components/view-switcher";
import {
  CheckSeriesOccurrence,
  GetStoredEvent,
  ListCalendars,
  ListEventOccurrences,
} from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { GetDeparturePreparation, ListPreparationChoices } from "#queries/departure-preparation";
import { GetEventTravel } from "#queries/travel";
import { UtcDateTime, Occurrence } from "@fridgedoor/calendar/model";
import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import { Effect, Equal, Layer, Schema, Stream, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, UiSchema, Renderer } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { calendarClockMessageFields, visibleCalendarClock } from "../components/calendar-clock.ts";
import {
  CalendarDate,
  calendarDateLabel,
  calendarDayRange,
  calendarPeriod,
  calendarPeriodLabel,
  occurrencesOnDay,
} from "#domain/day-range";
import { newEventDraft, OpenEventEditor } from "../calendar/event-draft.ts";
import {
  EditLocalEventAction,
  EventEditorEvents,
  LocalEventEditorNoDeps,
  RemoveLocalEvent,
  SaveLocalEvent,
  SaveRepeatingEvent,
} from "../calendar/event-editor.ts";
import {
  ChangeEventPreparation,
  eventPreparationEditor,
  RefreshEventPreparation,
} from "../calendar/event-preparation-editor.ts";
import {
  eventTravelEditor,
  RefreshEventTravel,
  SaveEventTravel,
} from "../calendar/event-travel-editor.ts";
import { JumpToDate } from "../calendar/jump-to-date.ts";
import {
  calendarMonthLabel,
  calendarMonthPeriod,
  MonthViewNoDeps,
} from "../calendar/month-view.ts";
import {
  CalendarTimeViewsNoDeps,
  OpenScheduleReview,
  compactCalendarMedia,
} from "../calendar/time-views.ts";
import {
  isFinalOccurrenceFailure,
  occurrenceDetailsStatus,
  scheduleStatus,
  settledOccurrences,
} from "../calendar/occurrence-details.ts";
import { PeopleSchedule, peopleDetailTriggerId } from "../calendar/people-view.ts";
import { AppRoute, CalendarRoute, HouseholdCalendarView } from "../routes.ts";
import { CalendarApi, DeparturePreparationApi, MembersApi, TasksApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "../calendar/calendar.css";

const { day } = AgendaEvents.cases.PressedDay.fields;

const { calendarId, occurrenceId } = AgendaEvents.cases.PressedOccurrence.fields;

const eventFields = { day, calendarId, occurrenceId };

const stepLabels = { 1: "day", 3: "3 days", 7: "week" };

function calendarNavigation(date: string, locale: string, monthly: boolean, dayCount: 1 | 3 | 7) {
  if (monthly) {
    return { ...calendarMonthPeriod(date), label: calendarMonthLabel(date, locale), step: "month" };
  }

  const period = calendarPeriod(date, dayCount);

  return {
    ...period,
    label: calendarPeriodLabel(period.dateAt(period.index), period.daysAt(period.index), locale),
    step: stepLabels[dayCount],
  };
}

const Selection = UiSchema.TaggedEnum({
  Day: { day, openerZone: Schema.String },
  Event: {
    ...eventFields,
    openerZone: Schema.String,
    snapshot: Occurrence,
    timeZone: Schema.String,
  },
});

const AgendaMessage = UiSchema.TaggedEnum({
  PressedDay: { day },
  PressedOccurrence: eventFields,
  ReconciledDetails: {},
  ClickedEditEvent: OpenEventEditor.fields,
  ClosedDetails: {},
  ClickedRetry: {},
});

const calendarRoot = Html.ref("CalendarSchedule", "section");

const FocusChoreTarget = Command.make(
  "calendar/FocusChoreTarget",
  {
    args: {
      expanded: Schema.Boolean,
      time: Schema.optional(Schema.Struct({ date: CalendarDate, minute: Schema.Natural })),
    },
  },
  ({ expanded, time }) =>
    Effect.gen(function* () {
      const found = yield* Renderer.Refs.use((refs) => refs.lookup(calendarRoot));

      if (Option.isNone(found)) return;
      const root = found.value;

      if (time === undefined) {
        const target = root.querySelector<HTMLElement>(
          expanded ? "#calendar-chores-panel" : "#calendar-show-list",
        );

        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: expanded ? "start" : "nearest" });

        return;
      }

      const marker = root.querySelector<HTMLElement>(
        `[data-point-day="${time.date}"][data-point-minute="${time.minute}"]`,
      );

      marker?.focus({ preventScroll: true });
      marker?.scrollIntoView({ block: "center", inline: "nearest" });
    }),
);

const calendarHeading = Html.ref("CalendarHeading", "h1");

const PageMessage = UiSchema.TaggedEnum({
  DismissedHiddenIssue: {},
  ...calendarClockMessageFields,
  ReceivedHouseholdChange: {},
  ClickedRetry: {},
  PickedDate: { date: Schema.optional(CalendarDate) },
  PickedMonthAgendaDate: { date: CalendarDate },
  PickedMember: { memberId: Schema.NullOr(Id) },
  ToggledChores: { enabled: Schema.Boolean },
  ToggledChoreList: {},
  RequestedTime: { date: CalendarDate, minute: Schema.Natural },
  PickedView: { view: HouseholdCalendarView },
  ChangedCalendarWidth: { compact: Schema.Boolean },
  ClickedAddEvent: {
    day: CalendarDate,
    calendarId: Id,
    triggerId: Schema.String,
    timeZone: Schema.String,
  },
  ClickedEditEvent: OpenEventEditor.fields,
  ClosedEventEditor: {},
  OpenedReview: OpenScheduleReview.fields,
  ClosedReview: { changed: Schema.Boolean },
  LostReviewOpener: {},
});

/** Refresh the calendar and the roster and calendar metadata it displays. */
export class RefreshCalendar extends Command.Service<RefreshCalendar>()(
  "calendar/RefreshCalendar",
  {
    invalidates: () => [
      ListCalendars,
      ListTaskOccurrences,
      ListMembers,
      ListEventOccurrences,
      GetStoredEvent,
      CheckSeriesOccurrence,
      GetEventTravel,
      GetDeparturePreparation,
      ListPreparationChoices,
    ],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

const matchesEvent = (
  occurrence: Occurrence,
  selected: Pick<typeof Selection.cases.Event.Type, "calendarId" | "occurrenceId">,
) => occurrence.event.calendarId === selected.calendarId && occurrence.id === selected.occurrenceId;

const DayAgendaProps = Schema.Struct({
  view: Schema.Literals(["agenda", "people"]),
  zoneReview: Schema.optional(ZoneReview),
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

function reconciledAgendaDetails(
  selection: typeof Selection.Type | null,
  props: typeof DayAgendaProps.Type,
  result: Parameters<typeof settledOccurrences>[0],
) {
  if (selection === null || isFinalOccurrenceFailure(result)) return null;

  const { date, timeZone } = props;
  const changedZone = Selection.guards.Event(selection) && selection.timeZone !== timeZone;

  if (selection.day !== date && !changedZone) return null;

  const settled = settledOccurrences(result);
  const { calendarsById, occurrences } = visibleDay(props, settled ?? []);

  if (Selection.guards.Event(selection) && !calendarsById.has(selection.calendarId)) return null;

  if (settled === undefined) return selection;

  if (Selection.guards.Day(selection)) return occurrences.length === 0 ? null : selection;

  const snapshot = occurrences.find((item) => matchesEvent(item, selection));

  return snapshot === undefined
    ? null
    : Selection.Event({ ...selection, day: date, snapshot, timeZone });
}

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

/** Scope Agenda and People details and occurrence results to the active date and member. */
const DayAgenda = Html.component({
  name: "DayAgenda",
  props: DayAgendaProps,
  model: Schema.Struct({ selection: Schema.NullOr(Selection), returnToAgenda: Schema.Boolean }),
  message: AgendaMessage,
  events: EventEditorEvents,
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
  init: () => ({ selection: null, returnToAgenda: false }),
  update: {
    PressedDay: ($, event) =>
      $.evolve({
        selection: Selection.Day({ ...event, openerZone: $.props.timeZone }),
        returnToAgenda: false,
      }),
    PressedOccurrence: ($, event) => {
      const snapshot = AsyncResult.getOrElse($.queries.occurrences, () => []).find((item) =>
        matchesEvent(item, event),
      );

      return snapshot === undefined
        ? $.model
        : $.evolve({
            selection: Selection.Event({
              ...event,
              openerZone: $.props.timeZone,
              snapshot,
              timeZone: $.props.timeZone,
            }),
            returnToAgenda: false,
          });
    },
    ReconciledDetails: ($) => {
      const selection = reconciledAgendaDetails($.model.selection, $.props, $.queries.occurrences);

      return Equal.equals(selection, $.model.selection)
        ? $.model
        : $.evolve({ selection, returnToAgenda: selection === null });
    },
    ClosedDetails: ($) =>
      $.evolve({
        selection: null,
        returnToAgenda:
          $.model.selection !== null && $.model.selection.openerZone !== $.props.timeZone,
      }),
    ClickedEditEvent: ($, target) =>
      $.evolve({ selection: null }).emit(EventEditorEvents.ClickedEditEvent(target)),
    ClickedRetry: ($) => $.run(RefreshCalendar.make({})),
  },
  subscriptions: ({ model, props, queries: { occurrences: result } }) => {
    const selection = reconciledAgendaDetails(model.selection, props, result);

    return Equal.equals(selection, model.selection)
      ? []
      : [Subscription.make("agenda-details", Stream.succeed(AgendaMessage.ReconciledDetails()))];
  },
  view: (h, { selection: storedSelection, returnToAgenda }) => {
    const { date, now, timeZone, locale, members, member, view } = h.props;
    const result = h.queries.occurrences;

    const { range, membersById, visibleCalendars, calendarsById, occurrences } = visibleDay(
      h.props,
      shownReadValue(result) ?? [],
    );

    const occurrencesRead = presentRead(result);
    const selection = reconciledAgendaDetails(storedSelection, h.props, result);
    const selected = selection?._tag === "Event" ? selection : undefined;
    const occurrence = selected?.snapshot;
    const pending = selected !== undefined && selected.timeZone !== timeZone;

    const calendar = occurrence && calendarsById.get(occurrence.event.calendarId);
    const ownerId = calendar?.ownerId;
    const owner = ownerId == null ? ownerId : membersById.get(ownerId);
    const travel = eventTravelEditor(h, occurrence, pending);

    const preparation = eventPreparationEditor(
      h,
      occurrence,
      timeZone,
      members,
      pending,
      h.props.zoneReview,
    );

    const details = selected
      ? eventDetails(h, selected.snapshot, locale, selected.timeZone, {
          calendarName: calendar?.value.name,
          owner,
        })
      : selection?._tag === "Day"
        ? (scheduleStatus(
            h,
            calendarDateLabel(date, locale),
            result,
            AgendaMessage.ClickedRetry(),
          ) ?? dayDetails(h, calendarDateLabel(date, locale), occurrences))
        : null;

    const detailTriggerId = (event: AgendaEvents) => agendaDetailTriggerId(h, event);

    const triggerId =
      selection === null
        ? undefined
        : Selection.match(selection, {
            Day: () => detailTriggerId(AgendaEvents.PressedDay({ day: date })),
            Event: (event) =>
              view === "people"
                ? peopleDetailTriggerId(h, event)
                : detailTriggerId(AgendaEvents.PressedOccurrence(event)),
          });

    const restoreFocus = returnToAgenda || (storedSelection !== null && selection === null);

    const root = h.div.attrs({
      role: "region",
      "aria-label": view === "people" ? "Calendar people" : "Calendar agenda",
      tabindex: "-1",
      "data-final-focus": restoreFocus ? calendarDetailsId(h) : undefined,
    });

    return root.children(
      reportReadOutage(h, [result]),
      !("value" in occurrencesRead)
        ? CalendarFeedback(
            h,
            AsyncResult.isFailure(result) ? "Couldn’t load events for this date." : null,
            AgendaMessage.ClickedRetry(),
          )
        : view === "people"
          ? PeopleSchedule(h, {
              date,
              range: range.dates,
              timeZone,
              locale,
              members,
              calendars: visibleCalendars,
              occurrences,
              member,
              popupId: calendarDetailsId(h),
              openTriggerId: triggerId,
              onPress: AgendaMessage.PressedOccurrence,
            })
          : Agenda(h, {
              timetable: true,
              props: {
                occurrences,
                calendars: visibleCalendars,
                members,
                range: range.dates,
                now,
                zone: timeZone,
                locale,
                ...(!pending && selected && { selectedOccurrence: selected }),
                ...(selection?._tag === "Day" && { selectedDay: date }),
              },
              onEmit: {
                PressedDay: AgendaMessage.PressedDay,
                PressedOccurrence: AgendaMessage.PressedOccurrence,
              },
              detailTriggerId,
              detailsPopup: { id: calendarDetailsId(h), triggerId },
            }),
      CalendarDetails(
        h,
        details,
        AgendaMessage.ClosedDetails(),
        triggerId,
        undefined,
        [
          occurrence && pending && occurrenceDetailsStatus(h, result, AgendaMessage.ClickedRetry()),
          !pending &&
            occurrence &&
            calendar?.source === "local" &&
            triggerId !== undefined &&
            EditLocalEventAction(h, {
              props: { occurrence, calendar, timeZone, triggerId },
              onEmit: { ClickedEditEvent: AgendaMessage.ClickedEditEvent },
            }),
          travel,
          preparation,
        ],
        travel !== undefined,
      ),
    );
  },
});

/** Calendar route with query and household change services supplied by its caller. */
export const CalendarPageNoDeps = Html.component({
  name: "CalendarPage",
  props: Schema.Struct({
    route: CalendarRoute,
    zoneReview: Schema.optional(ZoneReview),
    timeZone: Schema.String,
  }),
  model: Schema.Struct({
    locale: Schema.String,
    visible: Schema.Boolean,
    compact: Schema.Boolean,
    now: Schema.NullOr(UtcDateTime),
    editor: Schema.NullOr(OpenEventEditor),
    review: Schema.NullOr(OpenScheduleReview),
    returnToCalendar: Schema.Boolean,
    expanded: Schema.Boolean,
  }),
  message: PageMessage,
  restore: false,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
  },
}).make({
  init: () => {
    const { locale } = Intl.DateTimeFormat().resolvedOptions();

    return {
      locale,
      visible: false,
      compact: false,
      now: null,
      editor: null,
      review: null,
      returnToCalendar: false,
      expanded: false,
    };
  },
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ChangedCalendarWidth: ($, { compact }) => $.evolve({ compact }),
    SampledCalendarClock: ($, { now }) => $.evolve({ now, visible: true }),
    ReceivedHouseholdChange: ($) => $.run(RefreshCalendar.make({})),
    ClickedRetry: ($) => $.run(RefreshCalendar.make({})),
    ClickedAddEvent: ($, { day, calendarId, triggerId, timeZone }) =>
      $.model.editor === null && $.props.timeZone === timeZone
        ? $.evolve({
            editor: {
              initial: newEventDraft(day, calendarId),
              original: null,
              zone: timeZone,
              triggerId,
            },
          })
        : $.model,
    ClickedEditEvent: ($, { _tag, ...editor }) =>
      $.model.editor === null ? $.evolve({ editor }) : $.model,
    OpenedReview: ($, { _tag, ...review }) =>
      $.model.review === null && $.model.editor === null
        ? $.evolve({ review, returnToCalendar: false })
        : $.model,
    LostReviewOpener: ($) =>
      $.model.review === null ? $.model : $.evolve({ returnToCalendar: true }),
    ClosedReview: ($, { changed }) =>
      $.evolve({
        review: null,
        returnToCalendar: changed || $.model.returnToCalendar,
      }),
    ClosedEventEditor: ($) => $.evolve({ editor: null }),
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
    PickedMonthAgendaDate: ($, { date }) =>
      $.props.route.search.calendarView === "month"
        ? $.run(
            Router.patchSearch(
              AppRoute,
              $.props.route,
              { date, calendarView: "agenda" },
              { history: "push" },
            ).pipe(Command.asNoop),
          )
        : $.model,
    DismissedHiddenIssue: ($) => $.run(HtmlCommand.focus(calendarHeading, () => Component.noop)),
    ToggledChoreList: ($) => {
      const expanded = !$.model.expanded;

      return $.evolve({ expanded }).run(FocusChoreTarget.make({ expanded }).pipe(Command.asNoop));
    },
    RequestedTime: ($, { date, minute }) =>
      $.run(FocusChoreTarget.make({ expanded: true, time: { date, minute } }).pipe(Command.asNoop)),
    ToggledChores: ($, { enabled }) =>
      $.evolve({ expanded: false }).run(
        Router.patchSearch(AppRoute, $.props.route, { chores: enabled ? "show" : undefined }).pipe(
          Command.asNoop,
        ),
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
    PickedView: ($, { view }) =>
      view === ($.props.route.search.calendarView ?? "agenda")
        ? $.model
        : $.run(
            Router.patchSearch(
              AppRoute,
              $.props.route,
              { calendarView: view },
              {
                history: "push",
              },
            ).pipe(Command.asNoop),
          ),
  },
  subscriptions: ({ model, props, queries }) => [
    visibleCalendarClock,
    model.review !== null &&
      !model.returnToCalendar &&
      (model.review.zone !== props.timeZone ||
        (model.review.dayCount !== 1 && model.review.dayCount !== (model.compact ? 3 : 7)) ||
        shownReadValue(queries.calendars) === undefined ||
        shownReadValue(queries.members) === undefined) &&
      Subscription.make("lost-schedule-opener", Stream.succeed(PageMessage.LostReviewOpener())),
    HtmlSubscription.onMediaQuery(compactCalendarMedia, (compact) =>
      PageMessage.ChangedCalendarWidth({ compact }),
    ),
    model.visible &&
      Subscription.make(
        "household-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(PageMessage.ReceivedHouseholdChange())),
      ),
  ],
  head: () => [Head.title("Calendar · fridgedoor")],
  view: (h, { locale, now, compact, editor, review, returnToCalendar, visible, expanded }) => {
    const { route, timeZone } = h.props;
    const { date: requestedDate, member, density, calendarView = "agenda" } = route.search;
    const { calendars, members } = h.queries;
    const roster = shownReadValue(members);

    const today =
      now === null
        ? undefined
        : Temporal.Instant.from(now).toZonedDateTimeISO(timeZone).toPlainDate().toString();

    const date = requestedDate ?? today;
    const timedView = calendarView === "week" || calendarView === "day";
    const supportsChores = calendarView !== "people";
    const showChores = supportsChores && route.search.chores === "show";
    const dayCount = calendarView === "week" ? (compact ? 3 : 7) : 1;

    const navigation =
      date === undefined
        ? undefined
        : calendarNavigation(date, locale, calendarView === "month", dayCount);

    const memberIds = new Set(roster?.map(({ id }) => id));

    const choresEnabled =
      showChores && roster !== undefined && (member === undefined || memberIds.has(member));

    const calendarList = shownReadValue(calendars);
    const availableCalendars = calendarList ?? [];

    const visibleCalendars = availableCalendars.filter(({ ownerId }) =>
      member === undefined
        ? ownerId === null || memberIds.has(ownerId)
        : ownerId === member && memberIds.has(ownerId),
    );

    const defaultLocal =
      visibleCalendars.find(({ source }) => source === "local") ??
      availableCalendars.find(({ source }) => source === "local");

    const addTrigger = h.id("add-event");
    const reviewId = h.id("calendar-schedule-review");

    const reviewedCalendar =
      review && visibleCalendars.find(({ value }) => value.id === review.calendar.value.id);

    const calendar = () => {
      if (
        roster === undefined ||
        calendarList === undefined ||
        now === null ||
        today === undefined ||
        date === undefined
      ) {
        const failed =
          presentRead(calendars).state === "error" || presentRead(members).state === "error";

        const feedback = CalendarFeedback(
          h,
          failed ? "Couldn’t load the calendar." : null,
          PageMessage.ClickedRetry(),
        );

        if (!timedView || !choresEnabled || date === undefined) return feedback;

        return h.div.children(
          Button(h, {
            id: "calendar-show-list",
            label: expanded ? "Hide chores" : "Open chores",
            variant: "secondary",
            expanded,
            controls: expanded ? "calendar-chores-panel" : undefined,
            onPress: PageMessage.ToggledChoreList(),
          }),
          feedback,
        );
      }

      if (member !== undefined && !roster.some(({ id }) => id === member)) {
        if (AsyncResult.isFailure(members))
          return CalendarFeedback(h, "Couldn’t load the calendar.", PageMessage.ClickedRetry());

        return h.p
          .class("calendar-feedback")
          .attr("role", "status")
          .children(
            "This person is no longer in the household. Choose Everyone or another person.",
          );
      }

      const display = { date, timeZone, locale, members: roster, zoneReview: h.props.zoneReview };

      if (calendarView === "month") {
        return MonthViewNoDeps(h, {
          props: { ...display, now, member, calendars: calendarList, editable: true, showChores },
          onEmit: {
            RequestedMonthDate: PageMessage.PickedDate,
            RequestedDateAgenda: PageMessage.PickedMonthAgendaDate,
            ClickedEditEvent: PageMessage.ClickedEditEvent,
          },
        });
      }

      return calendarView === "agenda" || calendarView === "people"
        ? DayAgenda(h, {
            key: JSON.stringify([calendarView, requestedDate, member]),
            props: { ...display, now, member, view: calendarView, calendars: visibleCalendars },
            onEmit: { ClickedEditEvent: PageMessage.ClickedEditEvent },
          })
        : CalendarTimeViewsNoDeps(h, {
            key: JSON.stringify([calendarView, dayCount, member]),
            props: {
              ...display,
              route,
              view: calendarView,
              choresExpanded: expanded,
              dayCount,
              reviewId: returnToCalendar ? undefined : reviewId,
              calendars: visibleCalendars,
            },
            onEmit: {
              OpenedReview: PageMessage.OpenedReview,
              ToggledChoreList: () => PageMessage.ToggledChoreList(),
              ClickedRetry: () => PageMessage.ClickedRetry(),
              ClickedEditEvent: PageMessage.ClickedEditEvent,
            },
          });
    };

    const chores =
      date !== undefined &&
      CalendarChoresNoDeps(h, {
        key: "calendar-chores",
        onEmit: {
          PickedChoreDate: ({ date: picked }) =>
            PageMessage.PickedDate(picked === today ? {} : { date: picked }),
          ToggledList: () => PageMessage.ToggledChoreList(),
          RequestedTime: ({ date, minute }) => PageMessage.RequestedTime({ date, minute }),
          DismissedHiddenIssue: () => PageMessage.DismissedHiddenIssue(),
        },
        props: {
          today,
          locale,
          dayCount,
          timedView,
          gridAvailable: calendarList !== undefined && now !== null,
          expanded,
          enabled: choresEnabled && calendarView !== "month",
          date,
          timeZone,
          member,
          members: roster ?? [],
          membersReady: AsyncResult.isSuccess(members),
          visible,
          zoneReview: h.props.zoneReview,
        },
      });

    const schedule = h.div.class(
      showChores && calendarView === "agenda" ? "calendar-with-chores" : "calendar-schedule",
    );

    const wrapper =
      showChores && timedView
        ? schedule.onMount(
            KeepPanelFocus({
              controls: [String(dayCount), String(calendarList !== undefined)],
              fallbackId: "calendar-show-list",
            }),
          )
        : showChores && calendarView === "month"
          ? schedule.onMount(GuardCompletionPress({}))
          : schedule;

    return h.section
      .class("calendar-page")
      .ref(calendarRoot)
      .attrs({ "data-density": density ?? "standard", "data-calendar-view": calendarView })
      .children(
        h.header.class("calendar-page-header").children(
          h.h1
            .ref(calendarHeading)
            .attrs({ tabindex: "-1", "data-final-focus": returnToCalendar ? reviewId : undefined })
            .children("Calendar"),
          h.button
            .class("calendar-action calendar-add-event")
            .attrs({ id: addTrigger, type: "button", "aria-haspopup": "dialog" })
            .disabled(date === undefined || defaultLocal === undefined)
            .on("click", () =>
              date !== undefined && defaultLocal !== undefined
                ? PageMessage.ClickedAddEvent({
                    day: date,
                    timeZone,
                    calendarId: defaultLocal.value.id,
                    triggerId: addTrigger,
                  })
                : undefined,
            )
            .children("Add event"),
        ),
        ViewSwitcher(h, {
          key: "calendar-view",
          value: calendarView,
          views: HouseholdCalendarView.literals,
          onPick: (view) => PageMessage.PickedView({ view }),
        }),
        date !== undefined &&
          now !== null &&
          navigation !== undefined &&
          DateNavigator(h, {
            label: navigation.label,
            previousLabel: `Previous ${navigation.step}`,
            nextLabel: `Next ${navigation.step}`,
            previousDisabled: navigation.index === 0,
            nextDisabled: navigation.index === navigation.max,
            todayDisabled: requestedDate === undefined,
            onPrevious: PageMessage.PickedDate({
              date: navigation.index === 0 ? date : navigation.dateIn(navigation.index - 1),
            }),
            onNext: PageMessage.PickedDate({
              date:
                navigation.index === navigation.max
                  ? date
                  : navigation.dateIn(navigation.index + 1),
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
        h.div.class("calendar-filters").children(
          roster !== undefined &&
            h.div.class("fd-member-picker-container").children(
              MemberPicker(h, {
                props: { members: roster, value: member ?? null },
                onEmit: { PickedMember: PageMessage.PickedMember },
              }),
            ),
          supportsChores &&
            Field(h, {
              key: "chores",
              label: "Show chores",
              kind: "switch",
              control: (field) =>
                Switch(h, {
                  field,
                  checked: showChores,
                  onToggle: (enabled) => PageMessage.ToggledChores({ enabled }),
                }),
            }),
        ),
        reportReadOutage(
          h,
          [members, ...(roster !== undefined && date !== undefined ? [calendars] : [])],
          review !== null || (showChores && AsyncResult.isFailure(members)),
        ),
        wrapper.children(!timedView && calendar(), chores, timedView && calendar()),
        review !== null &&
          ScheduleReview(h, {
            props: {
              selection: review,
              zoneConfirmed: h.props.zoneReview?.confirmed ?? true,
              calendarState:
                readWaiting(calendars) || readWaiting(members)
                  ? "checking"
                  : !AsyncResult.isSuccess(calendars) || !AsyncResult.isSuccess(members)
                    ? "failed"
                    : "ready",
              current:
                timeZone === review.zone &&
                review.zoneVersion === h.props.zoneReview?.version &&
                reviewedCalendar?.source === "local" &&
                reviewedCalendar.ownerId === review.calendar.ownerId &&
                reviewedCalendar.value.timeZone === review.calendar.value.timeZone,
              triggerId: review.triggerId,
              dialogId: reviewId,
              locale,
            },
            onEmit: {
              Closed: PageMessage.ClosedReview,
              RequestedRetry: () => PageMessage.ClickedRetry(),
            },
          }),
        editor !== null &&
          LocalEventEditorNoDeps(h, {
            props: { ...editor, calendars: availableCalendars, addTriggerId: addTrigger },
            onEmit: { Closed: () => PageMessage.ClosedEventEditor() },
          }),
      );
  },
});

/** Calendar with the household's live HTTP queries and change stream. */
export const CalendarPage = CalendarPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetStoredEvent.layer,
      GetEventTravel.layer,
      eventReminderExceptionEditorLayer,
      RefreshEventTravel.layer,
      SaveEventTravel.layer,
      GetDeparturePreparation.layer,
      ListPreparationChoices.layer,
      ChangeEventPreparation.layer,
      SetPreparationCompletion.layer,
      RefreshEventPreparation.layer,
      SaveLocalEvent.layer,
      SaveScheduleChange.layer,
      SaveRepeatingEvent.layer,
      RemoveLocalEvent.layer,
      ListCalendars.layer,
      ListMembers.layer,
      ListEventOccurrences.layer,
      HouseholdChanges.layer,
      RefreshCalendar.layer,
      ListTaskOccurrences.layer,
      WriteCalendarChore.layer,
    ).pipe(
      Layer.provide([
        CalendarApi.layer,
        DeparturePreparationApi.layer,
        MembersApi.layer,
        TasksApi.layer,
      ]),
    ),
  ),
);
