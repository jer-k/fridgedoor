import { KeepPanelFocus } from "#components/keep-panel-focus";
import { presentRead, shownReadValue } from "#domain/api/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { eventReminderExceptionEditorLayer } from "#calendars/components/event-reminder-exception-editor";
import { readWaiting } from "#api/queries/retry-failed-read";
import { ScheduleReview, SaveScheduleChange } from "#calendars/components/schedule-review";
import { ZoneReview } from "#domain/household/zone-review";
import { SetPreparationCompletion } from "#calendars/components/preparation-items";
import { DateNavigator } from "#components/date-navigator";
import { CalendarChoresNoDeps, WriteCalendarChore } from "#calendars/components/calendar-chores";
import { GuardCompletionPress } from "#tasks/components/completion-press";
import { Button } from "#components/ui/button";
import { Menu } from "#components/ui/menu";
import { chevronDown } from "#components/ui/icons/chevron-down";
import { Field } from "#components/ui/field";
import { Switch } from "#components/ui/switch";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { MemberPicker } from "#members/components/member-picker";
import { Row } from "#components/ui/row";
import { SegmentedControl } from "#components/ui/segmented-control";
import { CheckSeriesOccurrence } from "#calendars/queries/check-series-occurrence";
import { GetStoredEvent } from "#calendars/queries/get-stored-event";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListMembers } from "#members/queries/list-members";
import { GetDeparturePreparation } from "#calendars/queries/get-departure-preparation";
import { ListPreparationChoices } from "#calendars/queries/list-preparation-choices";
import { GetEventTravel } from "#calendars/queries/get-event-travel";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Schema, Stream, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, UiSchema, Renderer } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { calendarClockMessageFields, visibleCalendarClock } from "#components/calendar-clock";
import { CalendarDate, calendarPeriod, calendarPeriodLabel } from "#domain/calendars/day-range";
import { newEventDraft, OpenEventEditor } from "#domain/calendars/event-draft";
import {
  LocalEventEditorNoDeps,
  RemoveLocalEvent,
  SaveLocalEvent,
  SaveRepeatingEvent,
} from "#calendars/components/event-editor";
import {
  ChangeEventPreparation,
  RefreshEventPreparation,
} from "#calendars/components/event-preparation-editor";
import { RefreshEventTravel, SaveEventTravel } from "#calendars/components/event-travel-editor";
import { JumpToDate } from "#calendars/components/jump-to-date";
import {
  calendarMonthLabel,
  calendarMonthPeriod,
  MonthViewNoDeps,
} from "#calendars/components/month-view";
import {
  CalendarTimeViewsNoDeps,
  OpenScheduleReview,
  compactCalendarMedia,
} from "#calendars/components/time-views";
import { AppRoute, CalendarRoute, HouseholdCalendarView } from "#routes";
import { CalendarApi, DeparturePreparationApi, MembersApi, TasksApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import "../calendars/components/calendar.css";

import { calendarStatus } from "#calendars/components/calendar-status";
import { CalendarFeedback, DayAgenda } from "#calendars/components/day-agenda";

const stepLabels = { 1: "day", 3: "3 days", 7: "week" };

const viewLabels = {
  agenda: "Agenda",
  day: "Day",
  week: "Week",
  month: "Month",
  people: "People",
};

const viewOptions = HouseholdCalendarView.literals.map((value) => ({
  value,
  label: viewLabels[value],
}));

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

export const PageMessage = UiSchema.TaggedEnum({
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
  ChangedGoogleMenu: { links: Schema.NullOr(Schema.Array(Id)) },
  ClickedAddEvent: {
    day: CalendarDate,
    googleLinkId: Schema.optionalKey(Id),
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

function visibleToMember(
  calendars: typeof ListCalendars.success.Type,
  memberIds: ReadonlySet<string>,
  member: string | undefined,
) {
  return calendars.filter(({ ownerId }) =>
    member === undefined
      ? ownerId === null || memberIds.has(ownerId)
      : ownerId === member && memberIds.has(ownerId),
  );
}

function googleDestinations(calendars: typeof ListCalendars.success.Type) {
  return calendars.flatMap(({ googleWrites, google, googleLinkId, value }) =>
    googleWrites && google && googleLinkId ? [{ google, googleLinkId, value }] : [],
  );
}

function drawsOtherDays(review: typeof OpenScheduleReview.Type | null, compact: boolean) {
  return review !== null && review.dayCount !== 1 && review.dayCount !== (compact ? 3 : 7);
}

function sameDestinations(opened: readonly string[] | null, current: readonly string[]) {
  return opened?.length === current.length && current.every((key, i) => key === opened[i]);
}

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
    editorOpen: Schema.Boolean,
    editorCount: Schema.Natural,
    review: Schema.NullOr(OpenScheduleReview),
    returnToCalendar: Schema.Boolean,
    googleMenuFor: Schema.NullOr(Schema.Array(Id)),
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
      editorOpen: false,
      editorCount: 0,
      review: null,
      returnToCalendar: false,
      googleMenuFor: null,
      expanded: false,
    };
  },
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ChangedCalendarWidth: ($, { compact }) =>
      $.evolve({
        compact,
        returnToCalendar: $.model.returnToCalendar || drawsOtherDays($.model.review, compact),
      }),
    SampledCalendarClock: ($, { now }) => $.evolve({ now, visible: true }),
    ReceivedHouseholdChange: ($) => $.run(RefreshCalendar.make({})),
    ClickedRetry: ($) => $.run(RefreshCalendar.make({})),
    ChangedGoogleMenu: ($, { links }) => $.evolve({ googleMenuFor: links }),
    ClickedAddEvent: ($, { day, calendarId, triggerId, timeZone, ...target }) =>
      !$.model.editorOpen && $.props.timeZone === timeZone
        ? $.evolve({
            editorOpen: true,
            editorCount: $.model.editorCount + 1,
            editor: {
              initial: newEventDraft(day, calendarId),
              ...target,
              original: null,
              zone: timeZone,
              triggerId,
            },
          })
        : $.model,
    ClickedEditEvent: ($, { _tag, ...editor }) =>
      $.model.editorOpen
        ? $.model
        : $.evolve({ editor, editorOpen: true, editorCount: $.model.editorCount + 1 }),
    OpenedReview: ($, { _tag, ...review }) =>
      $.model.review === null && !$.model.editorOpen
        ? $.evolve({ review, returnToCalendar: drawsOtherDays(review, $.model.compact) })
        : $.model,
    LostReviewOpener: ($) =>
      $.model.review === null ? $.model : $.evolve({ returnToCalendar: true }),
    ClosedReview: ($, { changed }) =>
      $.evolve({
        review: null,
        returnToCalendar: changed || $.model.returnToCalendar,
      }),
    ClosedEventEditor: ($) => $.evolve({ editorOpen: false }),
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
    model.googleMenuFor !== null &&
      !sameDestinations(
        model.googleMenuFor,
        googleDestinations(
          visibleToMember(
            shownReadValue(queries.calendars) ?? [],
            new Set(shownReadValue(queries.members)?.map(({ id }) => id)),
            props.route.search.member,
          ),
        ).map(({ googleLinkId }) => googleLinkId),
      ) &&
      Subscription.make(
        "close-google-menu",
        Stream.succeed(PageMessage.ChangedGoogleMenu({ links: null })),
      ),
    model.review !== null &&
      !model.returnToCalendar &&
      (model.review.zone !== props.timeZone ||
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
  view: (
    h,
    {
      locale,
      now,
      compact,
      editor,
      editorOpen,
      editorCount,
      review,
      returnToCalendar,
      visible,
      expanded,
      googleMenuFor,
    },
  ) => {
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
    const showChores = route.search.chores === "show";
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

    const visibleCalendars = visibleToMember(availableCalendars, memberIds, member);

    const defaultLocal =
      visibleCalendars.find(({ source }) => source === "local") ??
      availableCalendars.find(({ source }) => source === "local");

    const destinations = googleDestinations(visibleCalendars);
    const headingId = h.id("calendar-title");

    const googleTrigger =
      destinations.length === 0
        ? headingId
        : h.id(
            destinations.length === 1
              ? "google-add-" + destinations[0]?.googleLinkId
              : "google-menu-trigger",
          );

    const actions = destinations.flatMap(({ google, googleLinkId, value }) =>
      date === undefined
        ? []
        : [
            {
              key: googleLinkId,
              label: destinations.some(
                (other) => other.value.id !== value.id && other.value.name === value.name,
              )
                ? value.name + " · " + google.calendarId
                : value.name,
              onPress: PageMessage.ClickedAddEvent({
                day: date,
                timeZone,
                calendarId: value.id,
                googleLinkId,
                triggerId: googleTrigger,
              }),
            },
          ],
    );

    const [first] = actions;
    const links = actions.map(({ key }) => key);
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

        return calendarStatus(
          h,
          "This person is no longer in the household. Choose Everyone or another person.",
        );
      }

      const display = {
        editorOpen: editorOpen || review !== null,
        date,
        timeZone,
        locale,
        members: roster,
        zoneReview: h.props.zoneReview,
      };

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

      if (calendarView === "people") return null;

      return calendarView === "agenda"
        ? DayAgenda(h, {
            key: JSON.stringify([calendarView, requestedDate, member]),
            props: { ...display, now, member, view: calendarView, calendars: visibleCalendars },
            onEmit: {
              ClickedChore: () => undefined,
              ClickedEditEvent: PageMessage.ClickedEditEvent,
              ClickedRetry: () => PageMessage.ClickedRetry(),
            },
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
          ClickedEditEvent: PageMessage.ClickedEditEvent,
          ClickedRetry: () => PageMessage.ClickedRetry(),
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
          people:
            calendarView === "people" &&
            now !== null &&
            calendarList !== undefined &&
            roster !== undefined &&
            (member === undefined || memberIds.has(member))
              ? { editorOpen, now, calendars: visibleCalendars, requestedDate }
              : undefined,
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

    const dated = now !== null && date !== undefined && navigation !== undefined;
    const step = calendarView === "month" ? "month" : stepLabels[dayCount];

    const heading = h.h1
      .id(headingId)
      .ref(calendarHeading)
      .attrs({ tabindex: "-1", "data-final-focus": returnToCalendar ? reviewId : undefined })
      .children("Calendar");

    const addEvent = Button(h, {
      id: addTrigger,
      label: "Add event",
      variant: "primary",
      opensDialog: true,
      disabled: date === undefined || defaultLocal === undefined,
      onPress:
        date === undefined || defaultLocal === undefined
          ? undefined
          : PageMessage.ClickedAddEvent({
              day: date,
              timeZone,
              calendarId: defaultLocal.value.id,
              triggerId: addTrigger,
            }),
    });

    const addToGoogle =
      first !== undefined &&
      (actions.length === 1
        ? Button(h, {
            key: first.key,
            id: googleTrigger,
            label: "Add to Google",
            opensDialog: true,
            onPress: first.onPress,
          })
        : Menu(h, {
            id: h.id("google-destinations"),
            open: sameDestinations(googleMenuFor, links),
            onOpen: PageMessage.ChangedGoogleMenu({ links }),
            onClose: PageMessage.ChangedGoogleMenu({ links: null }),
            trigger: (part) =>
              Button(h, {
                id: googleTrigger,
                label: "Add to Google",
                trailingIcon: chevronDown,
                part,
              }),
            items: actions,
          }));

    const header = Row(h, {
      element: h.header,
      justify: "between",
      children: [heading, Row(h, { gap: "small", children: [addEvent, addToGoogle] })],
    });

    const views = SegmentedControl(h, {
      key: "calendar-view",
      label: "Calendar view",
      value: calendarView,
      options: viewOptions,
      onSelect: (view) => PageMessage.PickedView({ view }),
    });

    const jump = JumpToDate(h, {
      props: { date, now, timeZone, locale },
      onEmit: {
        PickedDate: ({ date: picked }) =>
          PageMessage.PickedDate(picked === today ? {} : { date: picked }),
      },
    });

    const dateBar = DateNavigator(h, {
      label: navigation?.label ?? "Loading date…",
      loading: navigation === undefined,
      previousLabel: `Previous ${step}`,
      nextLabel: `Next ${step}`,
      previousDisabled: !dated || navigation.index === 0,
      nextDisabled: !dated || navigation.index === navigation.max,
      todayDisabled: !dated || requestedDate === undefined,
      onPrevious: PageMessage.PickedDate({
        date: !dated || navigation.index === 0 ? date : navigation.dateIn(navigation.index - 1),
      }),
      onNext: PageMessage.PickedDate({
        date:
          !dated || navigation.index === navigation.max
            ? date
            : navigation.dateIn(navigation.index + 1),
      }),
      onToday: PageMessage.PickedDate({}),
      action: jump,
    });

    const people = h.div.class("calendar-people").children(
      roster !== undefined &&
        MemberPicker(h, {
          props: { members: roster, value: member ?? null },
          onEmit: { PickedMember: PageMessage.PickedMember },
        }),
    );

    const choresSwitch = Field(h, {
      key: "chores",
      label: "Show chores",
      kind: "switch",
      control: (field) =>
        Switch(h, {
          field,
          checked: showChores,
          onToggle: (enabled) => PageMessage.ToggledChores({ enabled }),
        }),
    });

    return h.section
      .class("calendar-page")
      .ref(calendarRoot)
      .attrs({ "data-density": density ?? "standard", "data-calendar-view": calendarView })
      .children(
        header,
        views,
        dateBar,
        Row(h, { children: [people, choresSwitch] }),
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
                reviewedCalendar?.source === review.calendar.source &&
                (reviewedCalendar.source === "local" ||
                  (reviewedCalendar.source === "google" &&
                    reviewedCalendar.googleWrites === true &&
                    reviewedCalendar.googleLinkId !== undefined &&
                    reviewedCalendar.googleLinkId === review.calendar.googleLinkId)) &&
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
            key: String(editorCount),
            props: {
              ...editor,
              open: editorOpen,
              today,
              triggerId:
                editor.googleLinkId && editor.original === null ? googleTrigger : editor.triggerId,
              calendars: availableCalendars,
              addTriggerId: editor.googleLinkId ? googleTrigger : addTrigger,
            },
            onEmit: { Closed: () => PageMessage.ClosedEventEditor() },
          }),
      );
  },
});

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
