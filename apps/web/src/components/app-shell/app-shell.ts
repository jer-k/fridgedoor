import { GetWeather } from "#weather/queries/get-weather";
import { GetWeatherSettings } from "#weather/queries/get-weather-settings";
import { ListAnnouncements } from "#announcements/queries/list-announcements";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListEventOccurrences } from "#calendars/queries/list-event-occurrences";
import { ListCountdowns } from "#countdowns/queries/list-countdowns";
import { ListDeparturePreparation } from "#calendars/queries/list-departure-preparation";
import { GetDinnerDay } from "#meals/queries/get-dinner-day";
import { ListDinnerDays } from "#meals/queries/list-dinner-days";
import { ListMeals } from "#meals/queries/list-meals";
import { ListMembers } from "#members/queries/list-members";
import { GetMemberRewards } from "#rewards/queries/get-member-rewards";
import { ListRewards } from "#rewards/queries/list-rewards";
import { ListRewardReceipts } from "#rewards/queries/list-reward-receipts";
import { GetTaskRoutine } from "#tasks/queries/get-task-routine";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { ListTasks } from "#tasks/queries/list-tasks";
import { ListTaskViews } from "#tasks/queries/list-task-views";
import { ReadTaskStreaks } from "#tasks/queries/read-task-streaks";
import { ListDepartures } from "#calendars/queries/list-departures";
import { ListKitchenTimers } from "#kitchen-timers/queries/list-kitchen-timers";
import { DisplayColorScheme, DisplayId, DisplayPalette } from "@fridgedoor/domain/displays";
import { Effect, Predicate, Schema, Stream } from "effect";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { WallNightClock } from "../wall-night-clock.ts";
import { calendarClockMessageFields, calendarClockSubscriptions } from "../calendar-clock.ts";
import { ReadOutageNotice, ReadOutageReport } from "../read-outage-notice.ts";
import { HouseholdConnection } from "#household-changes/services/household-changes";
import { outageProbes } from "./outage-probe.ts";
import { MonitorAlbum } from "#photos/components/wall-playback";
import { DemoScreensaver } from "#displays/components/demo-screensaver";
import { FinishedTimers } from "#kitchen-timers/components/finished-timers";
import { ReminderCenter } from "#reminders/components/reminder-center";
import { AppRoute } from "#routes";
import { WallHold, wallHoldKey } from "./wall-hold.ts";
import { GuardCompletionPress } from "#tasks/components/completion-press";
import { DocumentAppearance } from "./document-appearance.ts";
import { isWallIdleView, wallIdleReturnLayer, WallIdleReturnNoDeps } from "./wall-idle-return.ts";

const Message = UiSchema.TaggedEnum({
  WokeWallDisplay: {},
  ClickedRetryOutage: {},
  DetectedLongDisconnect: {},
});

const NoticeMessage = UiSchema.TaggedEnum({
  ClickedRetryOutage: {},
  ...calendarClockMessageFields,
});

const RefreshOutageReads = Command.make("shell/RefreshOutageReads", {}, () =>
  Effect.all(
    [
      ListAnnouncements.invalidate(),
      ListCalendars.invalidate(),
      ListCountdowns.invalidate(),
      ListDeparturePreparation.invalidate(),
      ListDepartures.invalidate(),
      ListDinnerDays.invalidate(),
      ListEventOccurrences.invalidate(),
      ListKitchenTimers.invalidate(),
      ListMeals.invalidate(),
      GetWeather.invalidate(),
      GetWeatherSettings.invalidate(),
      ListMembers.invalidate(),
      ListRewards.invalidate(),
      GetMemberRewards.invalidate(),
      ListRewardReceipts.invalidate(),
      GetDinnerDay.invalidate(),
      GetTaskRoutine.invalidate(),
      ListTaskOccurrences.invalidate(),
      ListTasks.invalidate(),
      ListTaskViews.invalidate(),
      ReadTaskStreaks.invalidate(),
    ],
    { discard: true },
  ),
);

const RefreshTimersOnWake = Command.make("shell/RefreshTimersOnWake", {}, () =>
  ListKitchenTimers.invalidate(),
);

const RetryEvents = UiSchema.TaggedEnum({ RequestedRetry: {} });

const ShellReadOutage = Html.component({
  name: "ShellReadOutage",
  props: Schema.Struct({
    outage: ReadOutageReport,
    timeZone: Schema.optional(Schema.String),
    focusFallback: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({ now: Schema.NullOr(Schema.Finite), visible: Schema.Boolean }),
  message: NoticeMessage,
  events: RetryEvents,
  restore: false,
}).make({
  init: () => ({ now: null, visible: false }),
  update: {
    SampledCalendarClock: ($, { now }) => $.evolve({ now: Date.parse(now) }),
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ClickedRetryOutage: ($) => $.emit(RetryEvents.RequestedRetry()),
  },
  subscriptions: ({ props, model }) =>
    calendarClockSubscriptions(model.visible && props.outage !== null),
  view: (h, { now }) =>
    ReadOutageNotice(
      h,
      h.props.outage,
      now,
      h.props.timeZone,
      NoticeMessage.ClickedRetryOutage(),
      h.props.focusFallback,
    ),
});

export const AppShellNoDeps = Html.component({
  name: "AppShell",
  props: Schema.Struct({
    route: AppRoute,
    displayId: Schema.optionalKey(Schema.NullOr(DisplayId)),
    deviceTimeZone: Schema.optionalKey(Schema.String),
    outageTimeZone: Schema.optionalKey(Schema.String),
    outage: Schema.optionalKey(ReadOutageReport),
    monitorOutages: Schema.optionalKey(Schema.Boolean),
    appearance: Schema.optionalKey(
      Schema.Struct({ colorScheme: DisplayColorScheme, palette: DisplayPalette }),
    ),
  }),
  slots: ["content"],
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: {
    ClickedRetryOutage: ($) => $.run(RefreshOutageReads.make().pipe(Command.asNoop)),
    DetectedLongDisconnect: ($) => $.run(RefreshOutageReads.make().pipe(Command.asNoop)),
    WokeWallDisplay: ($) =>
      AppRoute.guards.Today($.props.route)
        ? $.run(RefreshTimersOnWake.make().pipe(Command.asNoop))
        : $.model,
  },
  subscriptions: ({ props }) => [
    props.monitorOutages === true &&
      !AppRoute.guards.Lists(props.route) &&
      Subscription.make(
        "outage-probe",
        Stream.unwrap(HouseholdConnection).pipe(
          outageProbes,
          Stream.as(Message.DetectedLongDisconnect()),
        ),
      ),
  ],
  view: (h) => {
    const { route, appearance, displayId, deviceTimeZone } = h.props;

    const { view, density: routeDensity } = Predicate.isTagged("NotFound")(route)
      ? {}
      : route.search;

    const density = routeDensity === "wall" ? routeDensity : undefined;
    const taskSearch = { view, density };
    const today = Predicate.isTagged("Today")(route);
    const calendar = Predicate.isTagged("Calendar")(route);
    const tasks = Predicate.isTagged("Tasks")(route);
    const lists = Predicate.isTagged("Lists")(route);
    const meals = Predicate.isTagged("Meals")(route);
    const settings = Predicate.isTagged("Settings")(route);
    const wall = isWallIdleView(route);

    const calendarSearch = {
      view,
      density,
      member: today || calendar ? route.search.member : undefined,
    };

    const mainId = h.props.monitorOutages === true ? h.id("main") : undefined;

    const main = h.main.class("app-main").attrs({
      id: mainId,
      tabindex: mainId === undefined ? undefined : "-1",
    });

    const nav = h.nav
      .class("app-nav")
      .attrs({ "aria-label": "Main navigation", "data-density": density });

    const links = [
      h.a
        .attrs({
          href: AppRoute.Today.href({ search: calendarSearch }),
          "aria-current": today ? "page" : undefined,
        })
        .children("Today"),
      h.a
        .attrs({
          href: calendar
            ? AppRoute.print(route)
            : AppRoute.Calendar.href({ search: calendarSearch }),
          "aria-current": calendar ? "page" : undefined,
        })
        .children("Calendar"),
      h.a
        .attrs({
          href: AppRoute.Tasks.href({ search: taskSearch }),
          "aria-current": tasks ? "page" : undefined,
        })
        .children("Tasks"),
      h.a
        .attrs({
          href: lists ? AppRoute.print(route) : AppRoute.Lists.href({ search: taskSearch }),
          "aria-current": lists ? "page" : undefined,
        })
        .children("Lists"),
      h.a
        .attrs({
          href: AppRoute.Meals.href({
            search: meals ? { ...route.search, recipe: undefined } : taskSearch,
          }),
          "aria-current": meals ? "page" : undefined,
        })
        .children("Meals"),
      h.a
        .attrs({
          href: AppRoute.Settings.href({ search: taskSearch }),
          "aria-current": settings ? "page" : undefined,
        })
        .children("Settings"),
    ];

    return WallIdleReturnNoDeps(h, {
      props: { route },
      onEmit: { Woke: () => Message.WokeWallDisplay() },
      view: (idle) => {
        const app = h.div.class("app").attrs({
          "data-wall": wall ? "" : undefined,
          inert: idle.dimmed || idle.screensaver !== null ? "" : undefined,
        });

        return (wall ? idle.screensaverShell(h.div) : h.div).children(
          appearance !== undefined &&
            h.span.attr("hidden", "").onMount(DocumentAppearance(appearance)),
          displayId && h.span.attr("hidden", "").onMount(MonitorAlbum({ id: displayId })),
          (idle.enabled ? idle.zone(app) : app).children(
            nav.children(
              h.div
                .class("app-brand")
                .children(
                  h.img
                    .class("app-mark")
                    .attrs({ src: "/icons/fridgedoor.svg", alt: "", width: "32", height: "32" }),
                  idle.canHold && WallHold(h, { key: wallHoldKey(route) }),
                ),
              ...links,
            ),
            (today || tasks ? main.onMount(GuardCompletionPress({})) : main).children(
              displayId != null &&
                deviceTimeZone !== undefined &&
                ReminderCenter(h, {
                  key: displayId,
                  props: {
                    id: displayId,
                    timeZone: deviceTimeZone,
                    paused: idle.dimmed || idle.screensaver !== null,
                    coveredSince: idle.coveredSince,
                    wall: density === "wall",
                  },
                }),
              ShellReadOutage(h, {
                props: {
                  outage: h.props.outage ?? null,
                  timeZone: h.props.outageTimeZone ?? deviceTimeZone,
                  focusFallback: mainId,
                },
                onEmit: () => Message.ClickedRetryOutage(),
              }),
              h.slots.content,
            ),
          ),
          idle.watchTimers &&
            FinishedTimers(h, {
              key: "screensaver-guard",
              props: { refreshOnHouseholdChange: !today, screensaverGuard: true },
            }),
          idle.screensaver !== null &&
            DemoScreensaver(h, {
              props: {
                slideSeconds: idle.screensaver.slideSeconds,
                display: { id: idle.screensaver.id, version: idle.screensaver.version },
              },
              slots: {
                wake: idle
                  .screensaverWakeButton(
                    h.button.class("demo-screensaver-wake").attr("type", "button"),
                  )
                  .children(h.span("Wake display")),
              },
            }),
          idle.dimmed &&
            WallNightClock(h, {
              timers: FinishedTimers(h, { props: { refreshOnHouseholdChange: !today } }),
              wake: idle.wakeButton(h.button),
            }),
        );
      },
    });
  },
});

export const AppShell = AppShellNoDeps.pipe(
  Component.provide([wallIdleReturnLayer, HouseholdConnection.layer]),
);
