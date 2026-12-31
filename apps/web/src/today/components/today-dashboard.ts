import { presentRead, shownReadValue } from "#domain/api/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#api/queries/retry-failed-read";
import { ZoneReview, RejectedZone, zoneReviewBlocked } from "#domain/household/zone-review";
import { SetPreparationCompletion } from "#calendars/components/preparation-items";
import { Agenda, agendaDetailTriggerId, AgendaEvents, AgendaMember } from "#components/agenda";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "#calendars/components/calendar-details";
import { ChoreProgressCard } from "#tasks/components/chore-progress-card";
import { DashboardGrid } from "#components/dashboard-grid";
import { MemberPicker, MemberPickerEvents } from "#members/components/member-picker";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Grid } from "#components/ui/grid";
import { HiddenText } from "#components/ui/hidden-text";
import { Icon } from "#components/ui/icon";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { x } from "#components/ui/icons/x";
import { PageHeader } from "#components/ui/page-header";
import { Row } from "#components/ui/row";
import { Text } from "#components/ui/text";
import { Skeleton } from "#components/ui/skeleton";
import { Stack } from "#components/ui/stack";
import { UpNextCard } from "#calendars/components/up-next-card";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListCountdowns } from "#countdowns/queries/list-countdowns";
import { ListDeparturePreparation } from "#calendars/queries/list-departure-preparation";
import { GetDinnerDay } from "#meals/queries/get-dinner-day";
import { ListKitchenTimers } from "#kitchen-timers/queries/list-kitchen-timers";
import { ListMembers } from "#members/queries/list-members";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { ListDepartures } from "#calendars/queries/list-departures";
import { GetWeather } from "#weather/queries/get-weather";
import { GetWeatherSettings } from "#weather/queries/get-weather-settings";
import { UtcDateTime, type Occurrence } from "@fridgedoor/calendar/model";
import { Departure, type StoredCalendar } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { PreparationChecklist } from "@fridgedoor/domain/departure-preparation";
import { TodayWidgets, type TodayWidgetId } from "@fridgedoor/domain/displays";
import { type Member } from "@fridgedoor/domain/members";
import {
  type VersionedTaskOccurrence,
  TaskCompletionTarget,
  TaskOccurrenceQuery,
} from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { DialogTrigger } from "effect/ui/kit";
import { calendarClockMessageFields, calendarClockSubscriptions } from "#components/calendar-clock";
import { nextCountdown } from "#countdowns/components/next-countdown";
import { RefreshHouseholdTimeZone } from "#household/components/household-time-zone-scope";
import { dinnerTitle } from "#meals/components/meal-draft";
import { AppRoute } from "#routes";
import {
  CalendarApi,
  CountdownsApi,
  DeparturePreparationApi,
  MealsApi,
  MembersApi,
  TasksApi,
  WeatherApi,
} from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { nextBoardRefresh } from "#domain/tasks/board-time";
import {
  CompletionWriteError,
  observeTaskCompletion,
  taskCompletionGuard,
  TaskCompletionObservation,
  writeTaskCompletion,
} from "#tasks/components/task-completion";
import { LoadingWeather, TodayWeather } from "#weather/components/today-weather";
import { occurrencesOnDay, projectToday, todayRange } from "#domain/today/day-projection";
import { TodayDeparture, preparationForDeparture } from "./today-departure.ts";
import orchardLandscape from "./orchard-landscape.svg?url";
import "./today.css";

function SummaryText<M>(h: Html.H<M>, title: "Tonight" | "Countdown", name: string) {
  return Stack(h, {
    gap: "xsmall",
    children: [
      Text(h, {
        element: h.h2,
        tone: "muted",
        size: "caption",
        strong: true,
        children: [title],
      }),
      Text(h, {
        element: title === "Tonight" ? h.p.attr("aria-live", "polite") : h.p,
        strong: true,
        children: [h.bdi.class("today-summary-name").children(name)],
      }),
    ],
  });
}

function SummaryCard<M>(h: Html.H<M>, summary: View.Input<M>, trailing: View.Input<M>) {
  return Card(h, {
    children: [Row(h, { grow: "first", gap: "small", children: [summary, trailing] })],
  });
}

const OrchardIllustration = <M>(h: Html.H<M>) =>
  h.img.class("today-orchard").attrs({
    src: orchardLandscape,
    alt: "",
    "aria-hidden": "true",
    width: "480",
    height: "264",
  });

const DayFields = AgendaEvents.cases.PressedDay.fields;

const OccurrenceFields = AgendaEvents.cases.PressedOccurrence.fields;

const MemberFilter = MemberPickerEvents.cases.PickedMember.fields.memberId;

const Selection = UiSchema.TaggedEnum({
  Day: { day: DayFields.day, memberId: MemberFilter },
  Occurrence: {
    day: OccurrenceFields.day,
    calendarId: OccurrenceFields.calendarId,
    occurrenceId: OccurrenceFields.occurrenceId,
    memberId: MemberFilter,
  },
});

const ChoreWriteFailure = Schema.Struct({
  slotId: Schema.String,
  reason: Schema.Literals(["conflict", "unavailable"]),
});

const choreWriteErrors = {
  conflict:
    "The current chore state conflicts with this change. Check its status before trying again.",
  unavailable: "Couldn’t confirm the chore change. Check its status before trying again.",
};

const ChoreWriteScope = {
  slotId: Schema.String,
  day: DayFields.day,
  timeZone: Schema.String,
};

const sameObservation = Schema.toEquivalence(TaskCompletionObservation);

export const TodayFilterEvents = UiSchema.TaggedEnum({
  PickedMember: { memberId: MemberFilter },
  UnavailableMember: { memberId: Id },
});

const OpenPreparation = Schema.Struct({
  departure: Departure,
  checklist: PreparationChecklist,
});

const Message = UiSchema.TaggedEnum({
  ...calendarClockMessageFields,
  DetectedNewerWeather: {},
  ReceivedHouseholdChange: {},
  OpenedPreparation: OpenPreparation.fields,
  ClosedPreparation: {},
  PickedMember: { memberId: MemberFilter },
  UnavailableMember: { memberId: Id },
  UnavailableDetails: {},
  ClickedRetry: {},
  ClickedMembersRetry: {},
  ClickedChoresRetry: {},
  ClickedDinnerRetry: {},
  ClickedCountdownRetry: {},
  FinishedMembersRetry: {},
  ToggledChore: {
    timeZone: Schema.String,
    day: DayFields.day,
    target: TaskCompletionTarget,
    checked: Schema.Boolean,
    observed: TaskCompletionObservation,
  },
  SettledChoreRead: {},
  SavedChore: ChoreWriteScope,
  FailedChoreWrite: {
    ...ChoreWriteScope,
    version: Schema.optional(Schema.Natural),
    reason: CompletionWriteError,
  },
  DismissedChoreError: {},
  DismissedChoreTimeZoneError: {},
  RequestedChoreTimeZoneRefresh: {},
  PressedAgendaDay: { day: DayFields.day },
  PressedEvent: {
    day: OccurrenceFields.day,
    calendarId: OccurrenceFields.calendarId,
    occurrenceId: OccurrenceFields.occurrenceId,
  },
  ClosedDetails: {},
});

export class RefreshToday extends Command.Service<RefreshToday>()("today/RefreshToday", {
  args: {
    area: Schema.Literals([
      "all",
      "calendar",
      "chores",
      "members",
      "dinner",
      "weather",
      "countdowns",
    ]),
  },
  invalidates: ({ area }) => {
    if (area === "members") return [ListMembers];

    if (area === "chores") return [ListTaskOccurrences];

    if (area === "dinner") return [GetDinnerDay];

    if (area === "countdowns") return [ListCountdowns];

    if (area === "weather") return [GetWeatherSettings];

    return [
      ListEventOccurrences,
      ListDepartures,
      ListDeparturePreparation,
      ListCalendars,
      ListMembers,
      GetDinnerDay,
      ...(area === "all"
        ? [ListTaskOccurrences, ListCountdowns, GetWeatherSettings, ListKitchenTimers]
        : []),
    ];
  },
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class WriteTodayChore extends Command.Service<WriteTodayChore>()("today/WriteTodayChore", {
  args: {
    slotId: Schema.String,
    target: TaskCompletionTarget,
    status: Schema.Literals(["done", "undo"]),
    timeZone: TaskOccurrenceQuery.fields.timeZone,
    observed: TaskCompletionObservation,
  },
  success: Schema.Void,
  error: CompletionWriteError,
  mode: "queue",
  group: ["slotId"],
  invalidates: () => [ListTaskOccurrences, ListDeparturePreparation],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ observed, ...args }) =>
          writeTaskCompletion(api, { ...args, guard: taskCompletionGuard(observed) }),
    ),
  );
}

const choreSlotId = ({ taskId, occurrenceKey, partOfDay, memberId }: TaskCompletionTarget) =>
  JSON.stringify([taskId, occurrenceKey, partOfDay, memberId ?? null]);

type Roster = ReadonlyArray<typeof Member.Type>;

const hasMember = (members: Roster, memberId: string) => members.some(({ id }) => id === memberId);

const actorVersion = (roster: Roster | undefined, memberId: string | null | undefined) =>
  memberId == null ? null : roster?.find(({ id }) => id === memberId)?.version;

const isUnavailableMember = (members: AsyncResult.AsyncResult<Roster, unknown>, memberId: string) =>
  AsyncResult.isSuccess(members) && !members.waiting && !hasMember(members.value, memberId);

function todayQuery({
  model: { now },
  props: { timeZone, memberId },
  queries: { members },
}: {
  readonly model: { readonly now: string | null };
  readonly props: { readonly timeZone: string; readonly memberId?: string | undefined };
  readonly queries: { readonly members: AsyncResult.AsyncResult<Roster, unknown> };
}): typeof TaskOccurrenceQuery.Type | undefined {
  if (now === null) return undefined;

  const { query } = todayRange(now, timeZone);

  if (memberId === undefined) return query;

  return Option.exists(AsyncResult.value(members), (roster) => hasMember(roster, memberId))
    ? { ...query, members: [memberId] }
    : undefined;
}

function showsChoreSlot(slotMemberId: string | null, memberId: string | null, roster?: Roster) {
  if (slotMemberId === null) return true;

  return memberId === null
    ? roster === undefined || hasMember(roster, slotMemberId)
    : slotMemberId === memberId;
}

const sameOccurrence = (
  event: Occurrence,
  selection: Pick<typeof Selection.cases.Occurrence.Type, "calendarId" | "occurrenceId">,
) => event.event.calendarId === selection.calendarId && event.id === selection.occurrenceId;

const matchesCalendarOwner = (
  ownerId: string | null | undefined,
  memberId: string | undefined,
  hasOwner: (id: string) => boolean,
) =>
  memberId === undefined
    ? ownerId !== undefined && (ownerId === null || hasOwner(ownerId))
    : ownerId === memberId;

function upcomingDeparture(
  now: string | null,
  memberId: string | undefined,
  {
    calendars,
    members,
    departures,
  }: {
    readonly calendars: AsyncResult.AsyncResult<ReadonlyArray<typeof StoredCalendar.Type>, unknown>;
    readonly members: AsyncResult.AsyncResult<Roster, unknown>;
    readonly departures: AsyncResult.AsyncResult<ReadonlyArray<typeof Departure.Type>, unknown>;
  },
) {
  const calendarList = shownReadValue(calendars);
  const membersList = shownReadValue(members);
  const departuresList = shownReadValue(departures);

  if (
    now === null ||
    calendarList === undefined ||
    membersList === undefined ||
    departuresList === undefined ||
    (memberId !== undefined && !hasMember(membersList, memberId))
  )
    return undefined;

  const owners = new Map(calendarList.map(({ value, ownerId }) => [value.id, ownerId]));
  const roster = new Set(membersList.map(({ id }) => id));
  const instant = Date.parse(now);

  return departuresList.find(
    ({ departureInstant, occurrence }) =>
      Date.parse(departureInstant) > instant &&
      matchesCalendarOwner(owners.get(occurrence.event.calendarId), memberId, (id) =>
        roster.has(id),
      ),
  );
}

const sampleAtDeparture = (at: string) =>
  Stream.fromEffect(
    Effect.gen(function* () {
      const deadline = Date.parse(at);
      let now = yield* Clock.currentTimeMillis;

      while (now < deadline) {
        yield* Effect.sleep(deadline - now);
        now = yield* Clock.currentTimeMillis;
      }

      return Message.SampledCalendarClock({
        now: Temporal.Instant.fromEpochMilliseconds(now).toString({ smallestUnit: "second" }),
      });
    }),
  );

function todayCalendar(
  now: string | null,
  props: {
    readonly timeZone: string;
    readonly density?: "wall" | undefined;
    readonly memberId?: string | undefined;
    readonly widgets?: typeof TodayWidgets.Type | undefined;
  },
  {
    calendars,
    members,
    occurrences,
  }: {
    readonly calendars: AsyncResult.AsyncResult<ReadonlyArray<typeof StoredCalendar.Type>, unknown>;
    readonly members: AsyncResult.AsyncResult<Roster, unknown>;
    readonly occurrences: AsyncResult.AsyncResult<ReadonlyArray<Occurrence>, unknown>;
  },
) {
  const calendarList = shownReadValue(calendars);
  const membersList = shownReadValue(members);
  const items = shownReadValue(occurrences);

  if (
    now === null ||
    calendarList === undefined ||
    membersList === undefined ||
    items === undefined
  )
    return null;

  const { timeZone, density, memberId, widgets } = props;
  const range = todayRange(now, timeZone);
  const rosterById = new Map(membersList.map((member) => [member.id, member]));
  const calendarsById = new Map(calendarList.map((calendar) => [calendar.value.id, calendar]));

  const visible = items.filter(({ event }) => {
    const ownerId = calendarsById.get(event.calendarId)?.ownerId;

    return matchesCalendarOwner(ownerId, memberId, (id) => rosterById.has(id));
  });

  const all = occurrencesOnDay(visible, range);
  const wall = density === "wall";
  const showHero = widgets === undefined ? wall : widgetShown(widgets, "up-next");
  const schedule = wall || showHero ? projectToday(all, now, range, showHero) : null;
  const hero = schedule?.hero ?? null;

  const agenda = wall
    ? (schedule?.remaining ?? all)
    : hero === null
      ? all
      : all.filter(
          (occurrence) =>
            !sameOccurrence(occurrence, {
              calendarId: hero.event.calendarId,
              occurrenceId: hero.id,
            }),
        );

  return {
    now,
    range,
    rosterById,
    calendarsById,
    calendars: calendarList,
    members: membersList,
    all,
    hero,
    agenda: widgetShown(widgets, "agenda") ? agenda : [],
    finished: wall && schedule?.status === "finished",
  };
}

type TodayCalendar = NonNullable<ReturnType<typeof todayCalendar>>;

function visibleSelection(
  selection: typeof Selection.Type | null,
  calendar: TodayCalendar | null,
  memberId: string | null,
) {
  if (
    selection === null ||
    calendar === null ||
    selection.memberId !== memberId ||
    selection.day !== calendar.range.dates.from
  )
    return null;

  if (Predicate.isTagged(selection, "Day"))
    return calendar.agenda.length === 0 ? null : { selection, occurrence: undefined };

  const { hero, agenda } = calendar;

  const occurrence =
    hero !== null && sameOccurrence(hero, selection)
      ? hero
      : agenda.find((item) => sameOccurrence(item, selection));

  return occurrence === undefined ? null : { selection, occurrence };
}

function widgetShown(widgets: typeof TodayWidgets.Type | undefined, id: typeof TodayWidgetId.Type) {
  return widgets === undefined || widgets.some((widget) => widget.id === id && widget.visible);
}

export const TodayDashboardNoDeps = Html.component({
  name: "TodayDashboard",
  props: Schema.Struct({
    timeZone: Schema.String,
    locale: Schema.String,
    density: Schema.optional(Schema.Literal("wall")),
    zoneReview: Schema.optional(ZoneReview),
    memberId: Schema.optional(Id),
    taskViewId: Schema.optional(Schema.String),
    taskBoardHref: Schema.optional(Schema.String),
    showKitchenTimers: Schema.optional(Schema.Boolean),
    showAnnouncements: Schema.optional(Schema.Boolean),
    showLayoutEditor: Schema.optional(Schema.Boolean),
    loadingLayout: Schema.optional(Schema.Boolean),
    headingId: Schema.optional(Schema.String),
    widgets: Schema.optional(TodayWidgets),
  }),
  model: Schema.Struct({
    visible: Schema.Boolean,
    now: Schema.NullOr(UtcDateTime),
    openPreparation: Schema.NullOr(OpenPreparation),
    day: Schema.NullOr(DayFields.day),
    selection: Schema.NullOr(Selection),
    pendingChores: Schema.Array(Schema.String),
    overdueChoreRefresh: Schema.Boolean,
    retryingMembers: Schema.Boolean,
    choreError: Schema.NullOr(ChoreWriteFailure),
    rejectedChoreTimeZone: Schema.NullOr(RejectedZone),
  }),
  message: Message,
  events: TodayFilterEvents,
  slots: ["kitchenTimers", "announcements", "rewardsProgress", "layoutEditor", "layoutFeedback"],
  restore: false,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    countdowns: { query: ListCountdowns, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
    weatherSettings: {
      query: GetWeatherSettings,
      args: ({ model }) => (model.visible ? {} : undefined),
    },
    dinner: {
      query: GetDinnerDay,
      args: ({ model: { now }, props: { timeZone } }) =>
        now === null ? undefined : { date: todayRange(now, timeZone).dates.from },
      dropPrevious: true,
    },
    chores: {
      query: ListTaskOccurrences,
      args: (context) => {
        const query = todayQuery(context);

        return query && { ...query, zoneVersion: context.props.zoneReview?.version };
      },
      onChange: (result) => (result.waiting ? undefined : Message.SettledChoreRead()),
      dropPrevious: true,
    },
    occurrences: {
      query: ListEventOccurrences,
      args: todayQuery,
      dropPrevious: true,
    },
    departures: {
      query: ListDepartures,
      args: todayQuery,
      dropPrevious: true,
    },
    preparation: {
      query: ListDeparturePreparation,
      args: (context) => {
        const query = todayQuery(context);

        if (query?.members === undefined) return query;

        return { ...query, assignees: query.members };
      },
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({
    visible: false,
    now: null,
    day: null,
    selection: null,
    openPreparation: null,
    pendingChores: [],
    overdueChoreRefresh: false,
    retryingMembers: false,
    choreError: null,
    rejectedChoreTimeZone: null,
  }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible, now: visible ? $.model.now : null }),
    SampledCalendarClock: ($, { now }) => {
      const { selection, day: previousDay, now: previous, choreError } = $.model;
      const { timeZone } = $.props;
      const day = todayRange(now, timeZone).dates.from;

      const sampled = $.evolve({
        now,
        day,
        selection: selection?.day === day ? selection : null,
        choreError: previousDay === day ? choreError : null,
      });

      const chores = AsyncResult.getOrElse($.queries.chores, () => []);

      return previous !== null &&
        previousDay === day &&
        Date.parse(now) >= nextBoardRefresh(Date.parse(previous), timeZone, chores)
        ? sampled.run(RefreshToday.make({ area: "chores" }))
        : sampled;
    },
    ReceivedHouseholdChange: ($) => $.run(RefreshToday.make({ area: "all" })),
    OpenedPreparation: ($, { departure, checklist }) =>
      $.evolve({
        openPreparation: { departure, checklist },
      }),
    ClosedPreparation: ($) => $.evolve({ openPreparation: null }),
    DetectedNewerWeather: ($) => $.run(RefreshToday.make({ area: "weather" })),
    PickedMember: ($, { memberId }) => {
      const roster = AsyncResult.value($.queries.members);

      if (memberId !== null && !Option.exists(roster, (members) => hasMember(members, memberId)))
        return $.model;

      return memberId === ($.props.memberId ?? null)
        ? $.model
        : $.evolve({ selection: null }).emit(TodayFilterEvents.PickedMember({ memberId }));
    },
    UnavailableMember: ($, { memberId }) =>
      memberId === $.props.memberId && isUnavailableMember($.queries.members, memberId)
        ? $.emit(TodayFilterEvents.UnavailableMember({ memberId }))
        : $.model,
    UnavailableDetails: ($) =>
      $.model.selection !== null &&
      visibleSelection(
        $.model.selection,
        todayCalendar($.model.now, $.props, $.queries),
        $.props.memberId ?? null,
      ) === null
        ? $.evolve({ selection: null })
        : $.model,
    ClickedRetry: ($) => $.run(RefreshToday.make({ area: "calendar" })),
    ClickedMembersRetry: ($) =>
      $.model.retryingMembers
        ? $.model
        : $.evolve({ retryingMembers: true }).run(
            RefreshToday.make({ area: "members" }).pipe(
              Command.as(Message.FinishedMembersRetry()),
              Command.afterRefetch("30 seconds"),
            ),
          ),
    FinishedMembersRetry: ($) => $.evolve({ retryingMembers: false }),
    ClickedChoresRetry: ($) => $.run(RefreshToday.make({ area: "chores" })),
    ClickedDinnerRetry: ($) => $.run(RefreshToday.make({ area: "dinner" })),
    ClickedCountdownRetry: ($) => $.run(RefreshToday.make({ area: "countdowns" })),
    ToggledChore: ($, { day, target, checked, observed, timeZone }) => {
      const result = $.queries.chores;
      const { pendingChores, choreError, rejectedChoreTimeZone } = $.model;
      const slotId = choreSlotId(target);
      const memberId = target.memberId ?? null;
      const roster = Option.getOrUndefined(AsyncResult.value($.queries.members));

      if (
        !AsyncResult.isSuccess(result) ||
        zoneReviewBlocked(rejectedChoreTimeZone, $.props) ||
        (rejectedChoreTimeZone !== null && result.waiting) ||
        ($.model.overdueChoreRefresh && result.waiting) ||
        $.model.now === null ||
        timeZone !== $.props.timeZone ||
        todayRange($.model.now, $.props.timeZone).dates.from !== day ||
        pendingChores.includes(slotId) ||
        !showsChoreSlot(memberId, $.props.memberId ?? null, roster)
      )
        return $.model;

      const occurrence = result.value.find(
        (item) =>
          item.taskId === target.taskId &&
          item.occurrenceKey === target.occurrenceKey &&
          item.partOfDay === target.partOfDay,
      );

      const slot = occurrence?.slots.find((slot) => slot.memberId === memberId);

      if (checked ? slot?.status !== "pending" && slot?.status !== "late" : slot?.status !== "done")
        return $.model;

      const current = observeTaskCompletion(occurrence, memberId, actorVersion(roster, memberId));

      if (current === undefined || !sameObservation(current, observed)) return $.model;

      const version = $.props.zoneReview?.version;
      const scope = { day, slotId, timeZone };

      return $.evolve({
        pendingChores: [...pendingChores, slotId],
        rejectedChoreTimeZone: null,
        choreError: choreError?.slotId === slotId ? null : choreError,
      }).run(
        WriteTodayChore.make({
          slotId,
          target,
          status: checked ? "done" : "undo",
          timeZone,
          observed,
        }).pipe(
          Command.match({
            onSuccess: () => Message.SavedChore(scope),
            onFailure: (reason) => Message.FailedChoreWrite({ ...scope, reason, version }),
          }),
          Command.afterRefetch("8 seconds"),
        ),
      );
    },
    SettledChoreRead: ($) =>
      $.model.overdueChoreRefresh ? $.evolve({ overdueChoreRefresh: false }) : $.model,
    SavedChore: ($, { slotId, day, timeZone }) =>
      $.evolve({
        pendingChores: $.model.pendingChores.filter((id) => id !== slotId),
        overdueChoreRefresh:
          timeZone === $.props.timeZone && $.model.day === day
            ? AsyncResult.isSuccess($.queries.chores) && $.queries.chores.waiting
            : $.model.overdueChoreRefresh,
      }),
    FailedChoreWrite: ($, { day, slotId, timeZone, reason, version }) => {
      const pendingChores = $.model.pendingChores.filter((id) => id !== slotId);

      if (reason === "time-zone-changed")
        return $.evolve({
          pendingChores,
          rejectedChoreTimeZone:
            ($.model.rejectedChoreTimeZone?.version ?? -1) > (version ?? -1)
              ? $.model.rejectedChoreTimeZone
              : { timeZone, version },
        }).run(
          RefreshHouseholdTimeZone.make().pipe(Command.asNoop),
          RefreshToday.make({ area: "all" }),
        );

      const failed = $.evolve({
        pendingChores,
        choreError:
          $.model.now !== null &&
          timeZone === $.props.timeZone &&
          todayRange($.model.now, timeZone).dates.from === day
            ? { slotId, reason }
            : $.model.choreError,
      });

      return reason === "conflict" ? failed.run(RefreshToday.make({ area: "members" })) : failed;
    },
    DismissedChoreError: ($) => $.evolve({ choreError: null }),
    DismissedChoreTimeZoneError: ($) =>
      zoneReviewBlocked($.model.rejectedChoreTimeZone, $.props) ||
      !AsyncResult.isSuccess($.queries.chores) ||
      $.queries.chores.waiting
        ? $.model
        : $.evolve({ rejectedChoreTimeZone: null }),
    RequestedChoreTimeZoneRefresh: ($) =>
      $.run(
        RefreshHouseholdTimeZone.make().pipe(Command.asNoop),
        RefreshToday.make({ area: "all" }),
      ),
    PressedAgendaDay: ($, { day }) =>
      $.evolve({
        selection: Selection.Day({ day, memberId: $.props.memberId ?? null }),
      }),
    PressedEvent: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({
        selection: Selection.Occurrence({
          day,
          calendarId,
          occurrenceId,
          memberId: $.props.memberId ?? null,
        }),
      }),
    ClosedDetails: ($) => $.evolve({ selection: null }),
  },
  subscriptions: ({ model, props, queries }) => {
    const departure = model.visible
      ? upcomingDeparture(model.now, props.memberId, queries)
      : undefined;

    return [
      ...calendarClockSubscriptions(model.visible),
      departure !== undefined &&
        Subscription.make("next-departure", departure.departureInstant, sampleAtDeparture),
      model.visible &&
        model.now !== null &&
        Subscription.make(
          "household-changes",
          Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
        ),
      props.memberId !== undefined &&
        isUnavailableMember(queries.members, props.memberId) &&
        Subscription.make("unavailable-member", props.memberId, (memberId) =>
          Stream.succeed(Message.UnavailableMember({ memberId })),
        ),
      model.selection !== null &&
        visibleSelection(
          model.selection,
          todayCalendar(model.now, props, queries),
          props.memberId ?? null,
        ) === null &&
        Subscription.make("unavailable-details", Stream.succeed(Message.UnavailableDetails())),
    ];
  },
  view: (
    h,
    {
      now,
      selection: storedSelection,
      pendingChores,
      overdueChoreRefresh,
      retryingMembers,
      choreError,
      rejectedChoreTimeZone,
      openPreparation,
    },
  ) => {
    const { timeZone, locale, density, taskViewId, taskBoardHref, widgets, loadingLayout } =
      h.props;

    const memberId = h.props.memberId ?? null;
    const { calendars, members, occurrences, dinner, preparation } = h.queries;
    const chores = h.queries.chores;
    const weatherSettings = shownReadValue(h.queries.weatherSettings);
    const range = now === null ? null : todayRange(now, timeZone);
    const day = range?.dates.from ?? null;
    const departure = upcomingDeparture(now, h.props.memberId, h.queries);

    const wall = density === "wall";
    const date = now === null ? null : new Date(now);

    const dateLabel =
      date === null
        ? null
        : new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone }).format(date);

    const clockLabel =
      date === null
        ? null
        : new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone }).format(date);

    const roster = shownReadValue(members);

    const observeChore = (target: TaskCompletionTarget, occurrence: VersionedTaskOccurrence) =>
      observeTaskCompletion(
        occurrence,
        target.memberId ?? null,
        actorVersion(roster, target.memberId),
      );

    const choreTimeZoneBlocked =
      zoneReviewBlocked(rejectedChoreTimeZone, h.props) || !AsyncResult.isSuccess(chores);

    const choreMessage = (key: string, message: string, action: View.Input<typeof Message.Type>) =>
      Row(h, {
        element: h.div.key(key),
        grow: "first",
        gap: "small",
        children: [Text(h, { element: h.p.attr("role", "alert"), children: [message] }), action],
      });

    const choreTimeZoneError =
      rejectedChoreTimeZone !== null &&
      choreMessage(
        "chore-zone-error",
        "The household time zone changed. Review today’s refreshed chores before trying again.",
        Button(h, {
          iconOnly: true,
          icon: choreTimeZoneBlocked ? refreshCw : x,
          label: choreTimeZoneBlocked ? "Refresh time zone" : "Dismiss time zone alert",
          disabled: readWaiting(chores),
          onPress: choreTimeZoneBlocked
            ? Message.RequestedChoreTimeZoneRefresh()
            : Message.DismissedChoreTimeZoneError(),
        }),
      );

    const choreRows = shownReadValue(chores)?.map((occurrence) => ({
      ...occurrence,
      slots: occurrence.slots.filter((slot) => showsChoreSlot(slot.memberId, memberId, roster)),
    }));

    const overdue = overdueChoreRefresh && chores.waiting;

    const choreLoadError =
      presentRead(chores).state === "error" || overdue
        ? choreMessage(
            "chore-load-error",
            overdue
              ? "Chore saved. The list hasn’t refreshed yet."
              : "Couldn’t load today’s chores.",
            Button(h, {
              iconOnly: true,
              icon: refreshCw,
              label: "Retry chores",
              disabled: readWaiting(chores) && !overdue,
              onPress: Message.ClickedChoresRetry(),
            }),
          )
        : null;

    const choreWriteError =
      choreError === null || range === null
        ? null
        : choreMessage(
            "chore-write-error",
            choreWriteErrors[choreError.reason],
            Button(h, {
              iconOnly: true,
              icon: x,
              label: "Dismiss chore alert",
              onPress: Message.DismissedChoreError(),
            }),
          );

    const status = (message: string) =>
      Text(h, { element: h.p.attr("role", "status"), tone: "muted", children: [message] });

    const choresCard =
      choreRows === undefined || range === null
        ? Card(h, {
            title: "Chores",
            children: [choreLoadError ?? status("Loading today’s chores…"), choreWriteError],
          })
        : ChoreProgressCard(h, {
            occurrences: choreRows,
            wall,
            members: roster ?? [],
            completionAction: (target, occurrence) =>
              JSON.stringify([
                timeZone,
                range.dates.from,
                target,
                observeChore(target, occurrence),
              ]),
            onToggle: (target, checked, occurrence) => {
              const observed = observeChore(target, occurrence);

              return observed === undefined
                ? undefined
                : Message.ToggledChore({
                    day: range.dates.from,
                    target,
                    checked,
                    observed,
                    timeZone,
                  });
            },
            isPending: (target) => pendingChores.includes(choreSlotId(target)),
            readOnly: (target) =>
              !AsyncResult.isSuccess(chores) ||
              overdue ||
              choreTimeZoneBlocked ||
              (rejectedChoreTimeZone !== null && chores.waiting) ||
              actorVersion(roster, target.memberId) === undefined,
            feedback: [choreLoadError, choreWriteError],
            taskBoardHref,
          });

    const knownDinner = shownReadValue(dinner);

    const retrySection = (label: string, retry: typeof Message.Type) =>
      Button(h, { iconOnly: true, icon: refreshCw, label, onPress: retry });

    const failedSection = (label: string, action: string, retry: typeof Message.Type) =>
      SummaryCard(
        h,
        Text(h, { element: h.p.attr("role", "alert"), children: [label] }),
        retrySection(action, retry),
      );

    const recipe = knownDinner?.dinner?.kind === "meal" ? knownDinner.dinner.meal.id : undefined;

    const dinnerName = knownDinner
      ? dinnerTitle(knownDinner.dinner)
      : AsyncResult.isFailure(dinner)
        ? "Couldn’t load dinner"
        : "Loading dinner…";

    const dinnerLink = (content: View.Content<typeof Message.Type>) =>
      now !== null &&
      day !== null &&
      h.a
        .key("tonight")
        .class("today-tonight")
        .attr(
          "href",
          AppRoute.Meals.href({ search: { date: day, view: taskViewId, density, recipe } }),
        )
        .children(
          content,
          HiddenText(h, { children: [recipe === undefined ? "Meal planner" : "View recipe"] }),
        );

    const summary = SummaryText(h, "Tonight", dinnerName);

    const tonight =
      presentRead(dinner).state === "error"
        ? SummaryCard(
            h,
            dinnerLink(summary),
            retrySection("Retry dinner", Message.ClickedDinnerRetry()),
          )
        : dinnerLink(SummaryCard(h, summary, Icon(h, { icon: chevronRight })));

    const next =
      range && nextCountdown(shownReadValue(h.queries.countdowns) ?? [], range.dates.from, locale);

    const countdown =
      range !== null &&
      (presentRead(h.queries.countdowns).state === "error"
        ? failedSection(
            "Couldn’t load countdowns.",
            "Retry countdowns",
            Message.ClickedCountdownRetry(),
          )
        : next &&
          h.section
            .key("countdown")
            .class("today-countdown")
            .attr("aria-label", "Countdown")
            .children(
              SummaryCard(
                h,
                SummaryText(h, "Countdown", next.name),
                Text(h, {
                  element: h.time.attr("datetime", next.date),
                  tone: "accent",
                  size: "caption",
                  numbers: true,
                  strong: true,
                  children: [next.remaining],
                }),
              ),
            ));

    const checklists = shownReadValue(preparation) ?? [];

    const nextChecklist =
      departure === undefined ? undefined : preparationForDeparture(departure, checklists);

    const isUpcoming =
      openPreparation === null ||
      (departure !== undefined &&
        sameOccurrence(departure.occurrence, {
          calendarId: openPreparation.checklist.departure.calendarId,
          occurrenceId: openPreparation.departure.occurrence.id,
        }));

    const displayedDeparture = isUpcoming ? departure : openPreparation?.departure;
    const displayedChecklist = openPreparation?.checklist ?? nextChecklist;
    const preparationWaiting = readWaiting(preparation) || readWaiting(h.queries.departures);

    const preparationFailed =
      AsyncResult.isFailure(preparation) || AsyncResult.isFailure(h.queries.departures);

    const currentChecklist = isUpcoming ? nextChecklist : undefined;

    const missingPreparation = () => {
      if (now === null || range === null || displayedDeparture === undefined) return "loading";

      const departureMs = Date.parse(displayedDeparture.departureInstant);

      if (departureMs <= Date.parse(now)) return "departed";

      if (departureMs < Date.parse(range.query.from) || departureMs >= Date.parse(range.query.to))
        return "unavailable";

      if (preparationWaiting) return "loading";

      return preparationFailed ? "failed" : "unavailable";
    };

    const departureCard =
      displayedDeparture !== undefined
        ? TodayDeparture(h, {
            departure: displayedDeparture,
            zoneReview: h.props.zoneReview,
            checklist: currentChecklist,
            preparationReadOnly: preparationFailed,
            displayedChecklist,
            isUpcoming,
            preparationMissing: currentChecklist === undefined ? missingPreparation() : undefined,
            preparationFeedback:
              displayedChecklist === undefined && presentRead(preparation).state === "error"
                ? failedSection(
                    "Couldn’t load preparation.",
                    "Retry preparation",
                    Message.ClickedRetry(),
                  )
                : null,
            preparationWaiting,
            now,
            locale,
            timeZone,
            members: roster ?? [],
            taskBoardHref,
            onOpened:
              displayedChecklist === undefined
                ? undefined
                : Message.OpenedPreparation({
                    departure: displayedDeparture,
                    checklist: displayedChecklist,
                  }),
            onClosed: Message.ClosedPreparation(),
          })
        : presentRead(h.queries.departures).state === "error"
          ? failedSection("Couldn’t load departures.", "Retry departures", Message.ClickedRetry())
          : null;

    const withTonight = (agenda: View.Content<typeof Message.Type>) =>
      Stack(h, {
        element: h.div.key("today-agenda-stack"),
        children: [
          departureCard,
          tonight ? Grid(h, { minColumn: "medium", children: [tonight, countdown] }) : countdown,
          agenda,
        ],
      });

    const choresWidget = h.div.key("today-chores").class("today-chores").children(choresCard);

    const calendar = () => {
      if (
        presentRead(members).state === "error" ||
        (AsyncResult.isFailure(members) &&
          memberId !== null &&
          roster !== undefined &&
          !hasMember(roster, memberId))
      ) {
        const showEveryone =
          memberId !== null &&
          Button(h, {
            label: "Show everyone",
            onPress: Message.PickedMember({ memberId: null }),
          });

        const feedback = Card(h, {
          children: [
            Row(h, {
              grow: "first",
              gap: "small",
              children: [
                Text(h, {
                  element: h.p.attr("role", "alert"),
                  children: ["Couldn’t load household members."],
                }),
                Button(h, {
                  iconOnly: true,
                  label: "Retry members",
                  icon: refreshCw,
                  pending: retryingMembers,
                  onPress: Message.ClickedMembersRetry(),
                }),
              ],
            }),
            HiddenText(h, {
              element: h.p.attr("role", "status"),
              children: [retryingMembers ? "Retrying members…" : ""],
            }),
            showEveryone,
          ],
        });

        return {
          feedback,
          blockedMember:
            memberId !== null && (roster === undefined || !hasMember(roster, memberId)),
        };
      }

      if (presentRead(occurrences).state === "error" || presentRead(calendars).state === "error") {
        return {
          feedback: failedSection(
            "Couldn’t load today’s calendar.",
            "Retry calendar",
            Message.ClickedRetry(),
          ),
        };
      }

      const data = todayCalendar(now, h.props, h.queries);

      if (data === null) {
        return { loading: Card(h, { children: [status("Loading today’s calendar…")] }) };
      }

      const { all, hero, rosterById, calendarsById } = data;
      const day = data.range.dates.from;
      const active = visibleSelection(storedSelection, data, memberId);
      const selection = active?.selection;
      const occurrence = active?.occurrence;
      const selectedCalendar = occurrence && calendarsById.get(occurrence.event.calendarId);
      const ownerId = selectedCalendar?.ownerId;

      const heroOwnerId =
        hero === null ? undefined : calendarsById.get(hero.event.calendarId)?.ownerId;

      const details = occurrence
        ? eventDetails(h, occurrence, locale, timeZone, {
            owner: ownerId == null ? ownerId : rosterById.get(ownerId),
            calendarName: selectedCalendar?.value.name,
          })
        : selection?._tag === "Day" && dateLabel !== null
          ? dayDetails(h, dateLabel, all)
          : null;

      const detailTriggerId = (event: AgendaEvents) => agendaDetailTriggerId(h, event);

      const heroTriggerId =
        hero === null
          ? undefined
          : h.id("hero-event-details", JSON.stringify([day, hero.event.calendarId, hero.id]));

      const daySelected = selection?._tag === "Day";
      const agendaSelected = selection?._tag === "Occurrence" && occurrence !== hero;
      const popupId = calendarDetailsId(h);

      const triggerId = daySelected
        ? detailTriggerId(AgendaEvents.PressedDay({ day }))
        : agendaSelected
          ? detailTriggerId(
              AgendaEvents.PressedOccurrence({
                day,
                calendarId: selection.calendarId,
                occurrenceId: selection.occurrenceId,
              }),
            )
          : occurrence === hero
            ? heroTriggerId
            : undefined;

      const empty =
        all.length === 0
          ? "Nothing is scheduled today."
          : data.finished
            ? "Today’s events have finished."
            : "No other events today.";

      const eventCard =
        hero !== null && heroTriggerId !== undefined
          ? UpNextCard(h, {
              occurrence: hero,
              now: Date.parse(data.now),
              timeZone,
              locale,
              owner: heroOwnerId == null ? undefined : rosterById.get(heroOwnerId),
              illustrated: widgets === undefined,
              action: Button(h, {
                iconOnly: true,
                id: heroTriggerId,
                key: heroTriggerId,
                label: "View event details",
                icon: chevronRight,
                part: (element) =>
                  DialogTrigger(h, {
                    element,
                    props: { popupId, open: triggerId === heroTriggerId },
                    onPress: Message.PressedEvent({
                      day,
                      calendarId: hero.event.calendarId,
                      occurrenceId: hero.id,
                    }),
                  }),
              }),
            })
          : null;

      const upNext =
        eventCard !== null && widgets === undefined
          ? h.div.class("today-hero").children(eventCard, OrchardIllustration(h))
          : eventCard;

      const agenda = Card(h, {
        title: wall ? "Remaining today" : "On the calendar",
        children: [
          h.div.class("today-agenda").children(
            Agenda(h, {
              layout: "embedded",
              headingLevel: 3,
              props: {
                occurrences: data.agenda,
                calendars: data.calendars,
                members: data.members,
                range: data.range.dates,
                now: data.now,
                zone: timeZone,
                locale,
                labels: { empty },
                ...(daySelected && { selectedDay: day }),
                ...(agendaSelected && { selectedOccurrence: selection }),
              },
              onEmit: {
                PressedDay: Message.PressedAgendaDay,
                PressedOccurrence: Message.PressedEvent,
              },
              detailTriggerId,
              detailsPopup: { id: popupId, triggerId },
              renderOwner: (member) => AgendaMember(h, member),
            }),
          ),
        ],
      });

      return {
        upNext,
        agenda,
        details: CalendarDetails(h, details, Message.ClosedDetails(), { triggerId }),
      };
    };

    const schedule = calendar();

    const shownWidget = (id: typeof TodayWidgetId.Type) =>
      !loadingLayout && (widgets === undefined || widgetShown(widgets, id));

    const outage = reportReadOutage(
      h,
      [
        ...(roster !== undefined ? [members] : []),
        ...(!loadingLayout &&
        (widgets === undefined || shownWidget("weather")) &&
        weatherSettings?.location != null &&
        weatherSettings.canConfigure
          ? [h.queries.weatherSettings]
          : []),
        ...(schedule.agenda !== undefined && (shownWidget("agenda") || shownWidget("up-next"))
          ? [calendars, occurrences]
          : []),
        ...(shownWidget("departure") && departure !== undefined
          ? [calendars, h.queries.departures]
          : []),
        ...(shownWidget("departure") &&
        departureCard &&
        displayedChecklist !== undefined &&
        nextChecklist !== undefined
          ? [preparation]
          : []),
        ...(shownWidget("chores") && !schedule.blockedMember ? [chores] : []),
        ...(shownWidget("tonight") ? [dinner] : []),
        ...(shownWidget("countdown") && countdown ? [h.queries.countdowns] : []),
      ],
      (shownWidget("chores") && choreRows !== undefined && !AsyncResult.isSuccess(chores)) ||
        (displayedChecklist !== undefined && preparationFailed),
    );

    const agenda = schedule.feedback ?? schedule.loading ?? schedule.agenda;

    const weather =
      now && weatherSettings?.canConfigure && weatherSettings.location !== null
        ? TodayWeather(h, {
            props: { now, locale, version: weatherSettings.version },
            onEmit: { DetectedNewerWeather: () => Message.DetectedNewerWeather() },
          })
        : null;

    const title = [
      PageHeader(h, { title: "Today", id: h.props.headingId }),
      h.div
        .class("today-clock")
        .children(now && h.time.attrs({ datetime: now, "aria-live": "off" }).children(clockLabel)),
    ];

    const headerWeather =
      widgets === undefined &&
      (AsyncResult.isInitial(h.queries.weatherSettings)
        ? h.div.class("today-weather-pending").attr("aria-hidden", "true").children()
        : weatherSettings?.canConfigure &&
          weatherSettings.location !== null &&
          (loadingLayout || !now ? LoadingWeather(h) : weather));

    const timers = h.props.showKitchenTimers && h.slots.kitchenTimers;
    const timersInHeader = widgets === undefined || !widgetShown(widgets, "kitchen-timers");
    const announcements = h.props.showAnnouncements && h.slots.announcements;
    const announcementsInGrid = widgets !== undefined && widgetShown(widgets, "announcements");

    const widgetContent = {
      weather,
      "kitchen-timers": timers,
      "up-next": schedule.upNext,
      departure: departureCard,
      tonight,
      countdown,
      agenda,
      chores: schedule.blockedMember ? null : choresWidget,
      announcements,
      "rewards-progress":
        memberId === null || (roster !== undefined && hasMember(roster, memberId))
          ? h.slots.rewardsProgress
          : null,
    } satisfies Readonly<
      Record<
        typeof TodayWidgetId.Type,
        | View.Content<typeof Message.Type, GetWeather | SetPreparationCompletion>
        | false
        | null
        | undefined
      >
    >;

    const visibleWidgets = widgets?.flatMap(({ id, size, visible }) => {
      const content = widgetContent[id];

      return visible && content ? [{ id, span: size === "wide" ? 2 : 1, content }] : [];
    });

    const emptyWidgets =
      widgets !== undefined &&
      Card(h, {
        children: [
          Text(h, {
            tone: "muted",
            children: [
              widgets.some(({ visible }) => visible)
                ? "No enabled widgets have content right now."
                : "No widgets to show. Use Customize Today to show widgets again.",
            ],
          }),
        ],
      });

    return h.section
      .class("today-dashboard")
      .attrs({
        "data-density": density ?? "standard",
        "data-custom-layout": widgets === undefined ? undefined : "",
      })
      .attr("data-prevent-idle", pendingChores.length > 0 ? "" : undefined)
      .children(
        outage,
        h.div.class("today-overview").children(
          h.div
            .class("today-masthead")
            .children(
              ...(wall
                ? title
                : [Stack(h, { gap: "xsmall", children: title }), OrchardIllustration(h)]),
            ),
          (h.props.showLayoutEditor || (timersInHeader && timers)) &&
            h.div
              .class("today-tools")
              .children(
                h.props.showLayoutEditor && h.slots.layoutEditor,
                timersInHeader && timers,
                loadingLayout && h.div.attr("aria-hidden", "true").children(),
              ),
          roster === undefined &&
            members.waiting &&
            h.div
              .class("today-pending-members")
              .children(Skeleton(h, { kind: "text", count: 1, label: "Loading people" })),
          roster &&
            roster.length > 0 &&
            MemberPicker(h, {
              props: { members: roster, value: memberId },
              onEmit: { PickedMember: Message.PickedMember },
            }),
          range &&
            !loadingLayout &&
            (widgets !== undefined || !schedule.loading) &&
            h.time
              .class("today-overview-date")
              .attr("datetime", range.dates.from)
              .children(dateLabel),
          headerWeather,
        ),
        choreTimeZoneError,
        h.props.showLayoutEditor && h.slots.layoutFeedback,
        !loadingLayout &&
          (visibleWidgets === undefined
            ? Grid(h, {
                minColumn: wall ? "wide" : "medium",
                gap: "xlarge",
                children: [
                  Stack(h, { children: [schedule.upNext, withTonight(agenda)] }),
                  !schedule.blockedMember && choresWidget,
                ],
              })
            : [
                !widgetShown(widgets, "agenda") && schedule.feedback,
                visibleWidgets.length > 0
                  ? h.div
                      .class("today-custom-widgets")
                      .children(
                        DashboardGrid<typeof Message.Type, GetWeather | SetPreparationCompletion>(
                          h,
                          visibleWidgets,
                        ),
                        h.div.class("today-empty").children(emptyWidgets),
                      )
                  : emptyWidgets,
              ]),
        !announcementsInGrid && announcements,
        schedule.details,
      );
  },
});

export const TodayDashboard = TodayDashboardNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListCalendars.layer,
      ListCountdowns.layer,
      ListEventOccurrences.layer,
      ListDepartures.layer,
      ListDeparturePreparation.layer,
      ListMembers.layer,
      GetDinnerDay.layer,
      GetWeather.layer,
      GetWeatherSettings.layer,
      ListTaskOccurrences.layer,
      HouseholdChanges.layer,
      RefreshToday.layer,
      WriteTodayChore.layer,
      SetPreparationCompletion.layer,
    ).pipe(
      Layer.provide([
        CalendarApi.layer,
        CountdownsApi.layer,
        DeparturePreparationApi.layer,
        MealsApi.layer,
        MembersApi.layer,
        TasksApi.layer,
        WeatherApi.layer,
      ]),
    ),
  ),
);
