import { WallSettings } from "#photos/components/wall-settings";
import { AllowanceSettings } from "#allowances/components/allowance-settings";
import { RewardsSettings } from "#rewards/components/rewards-settings";
import { GetAdminAccess } from "#admin/queries/get-admin-access";
import { GetHealth } from "#api/queries/get-health";
import { ListCalendars } from "#calendars/queries/list-calendars";
import { ListIcsFeedAliases } from "#calendars/queries/list-ics-feed-aliases";
import { GetReminderSettings } from "#reminders/queries/get-reminder-settings";
import { ListMembers } from "#members/queries/list-members";
import { GetWeatherSettings } from "#weather/queries/get-weather-settings";
import {
  defaultDisplayAppearance,
  DisplayColorScheme,
  DisplayId,
  DisplayPalette,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import webPackage from "../../package.json" with { type: "json" };
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { PageHeader } from "#components/ui/page-header";
import { Row } from "#components/ui/row";
import { Section } from "#components/ui/section";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Skeleton } from "#components/ui/skeleton";
import { AppearanceSettings } from "#displays/components/appearance-settings";
import { DisplaySettings } from "#displays/components/display-settings";
import { NightScheduleSettings } from "#displays/components/night-schedule-settings";
import { PairingSettings } from "#displays/components/pairing-settings";
import { PrivatePhotoSettings } from "#displays/components/private-photo-settings";
import { ScreensaverSettings } from "#displays/components/screensaver-settings";
import { CalendarSettings } from "#calendars/components/calendar-settings";
import { CountdownSettings } from "#countdowns/components/countdown-settings";
import { HouseholdTimeZoneSettings } from "#household/components/household-time-zone-settings";
import { HouseholdTimeZoneState } from "#household/components/household-time-zone-scope";
import { HouseholdSettings } from "#household/components/household-settings";
import { RecognitionSettings } from "#tasks/components/recognition-settings";
import { ReminderSettings } from "#reminders/components/reminder-settings";
import { AppRoute } from "#routes";
import {
  AdminApi,
  CalendarApi,
  CalendarFeedsApi,
  MembersApi,
  RemindersApi,
  SystemApi,
  WeatherApi,
} from "#api/services/api";
import { WeatherSettings } from "#weather/components/weather-settings";
import "./settings.css";

/**
 * How the cards sized by the administrator, member and time zone reads are
 * drawn. "held" keeps the household cards behind a button, because drawing them
 * late would move the cards below.
 */
const HouseholdCards = Schema.Literals(["waiting", "drawn", "held"]);

const Message = UiSchema.TaggedEnum({
  StoppedWaitingForCards: { as: Schema.Literals(["drawn", "held"]) },
  AnsweredLowerCardReads: {},
  ReachedCardReadLimit: {},
  ClickedShowHouseholdSettings: {},
});

const AdministrationHeading = Html.ref("SettingsAdministrationHeading", "h3");

const householdCardReads = (
  access: AsyncResult.AsyncResult<{ readonly mode: string }, unknown>,
  members: AsyncResult.AsyncResult<unknown, unknown>,
  timeZone: typeof HouseholdTimeZoneState.Type,
): typeof HouseholdCards.Type => {
  if (AsyncResult.isInitial(access)) return "waiting";

  if (AsyncResult.isFailure(access)) return "held";

  if (access.value.mode !== "demo" && access.value.mode !== "disabled") return "drawn";

  const timeZoneAnswered = timeZone.saved !== null || timeZone.failed;

  if (AsyncResult.isInitial(members) || !timeZoneAnswered) return "waiting";

  return AsyncResult.isSuccess(members) && !timeZone.failed ? "drawn" : "held";
};

const lowerCardReadsAnswered = (
  reads: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown> | null>,
) => reads.every((read) => read === null || !AsyncResult.isInitial(read));

export const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  props: Schema.Struct({
    boardView: Schema.optional(Schema.String),
    wall: Schema.optionalKey(Schema.Boolean),
    timeZone: Schema.NullOr(Schema.String),
    householdTimeZone: HouseholdTimeZoneState,
    displayId: Schema.optionalKey(Schema.NullOr(DisplayId)),
    appearanceUnavailable: Schema.optionalKey(Schema.Boolean),
    appearance: Schema.optionalKey(
      Schema.Struct({ colorScheme: DisplayColorScheme, palette: DisplayPalette }),
    ),
  }),
  model: Schema.Struct({
    locale: Schema.String,
    householdCards: HouseholdCards,
    accessKnown: Schema.Boolean,
    lowerCardsShown: Schema.Boolean,
  }),
  message: Message,
  restore: false,
  queries: {
    access: { query: GetAdminAccess, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
    health: { query: GetHealth, args: () => ({}) },
    reminders: {
      query: GetReminderSettings,
      args: ({ props }) => (props.displayId ? { id: props.displayId } : undefined),
    },
    weather: { query: GetWeatherSettings, args: () => ({}) },
    calendars: { query: ListCalendars, args: () => ({}) },
    feeds: { query: ListIcsFeedAliases, args: () => ({}) },
  },
}).make({
  init: () => ({
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    householdCards: "waiting",
    accessKnown: false,
    lowerCardsShown: false,
  }),
  subscriptions: ({ model, props, queries }) => {
    const waiting = model.householdCards === "waiting";

    if (!waiting && model.lowerCardsShown) return [];

    const reads = householdCardReads(queries.access, queries.members, props.householdTimeZone);

    return [
      Subscription.make(
        "slow-card-reads",
        Stream.fromEffect(Effect.sleep("2 seconds")).pipe(
          Stream.as(Message.ReachedCardReadLimit()),
        ),
      ),
      waiting &&
        reads !== "waiting" &&
        Subscription.make(
          "answered-household-reads",
          Stream.succeed(Message.StoppedWaitingForCards({ as: reads })),
        ),
      !model.lowerCardsShown &&
        (!waiting || reads !== "waiting") &&
        lowerCardReadsAnswered([
          props.displayId ? queries.reminders : null,
          queries.weather,
          queries.calendars,
          queries.feeds,
          queries.members,
        ]) &&
        Subscription.make(
          "answered-lower-card-reads",
          Stream.succeed(Message.AnsweredLowerCardReads()),
        ),
    ];
  },
  update: {
    StoppedWaitingForCards: ($, { as }) =>
      $.model.householdCards === "waiting"
        ? $.evolve({ householdCards: as, accessKnown: AsyncResult.isSuccess($.queries.access) })
        : $.model,
    AnsweredLowerCardReads: ($) => $.evolve({ lowerCardsShown: true }),
    ReachedCardReadLimit: ($) => {
      if ($.model.householdCards !== "waiting") return $.evolve({ lowerCardsShown: true });

      const reads = householdCardReads(
        $.queries.access,
        $.queries.members,
        $.props.householdTimeZone,
      );

      return $.evolve({
        householdCards: reads === "waiting" ? "held" : reads,
        accessKnown: AsyncResult.isSuccess($.queries.access),
        lowerCardsShown: true,
      });
    },
    ClickedShowHouseholdSettings: ($) =>
      $.evolve({ householdCards: "drawn" }).run(
        HtmlCommand.focus(AdministrationHeading, () => Component.noop),
      ),
  },
  head: () => [Head.title("Settings · fridgedoor")],
  view: (h, { locale, householdCards, accessKnown, lowerCardsShown }) => {
    const page = h.div
      .class("settings-page")
      .attr("data-density", h.props.wall ? "wall" : undefined);

    const access = h.queries.access;
    const mode = Option.getOrNull(AsyncResult.value(access))?.mode;
    const localEditors = mode === "demo" || mode === "disabled";
    const members = Option.getOrUndefined(AsyncResult.value(h.queries.members));

    const cards =
      householdCards === "waiting"
        ? householdCardReads(access, h.queries.members, h.props.householdTimeZone)
        : householdCards;

    const held = cards === "held";

    const showsLowerCards =
      lowerCardsShown ||
      (cards !== "waiting" &&
        lowerCardReadsAnswered([
          h.props.displayId ? h.queries.reminders : null,
          h.queries.weather,
          h.queries.calendars,
          h.queries.feeds,
          h.queries.members,
        ]));

    const describesAccess =
      !held || (householdCards === "waiting" ? AsyncResult.isSuccess(access) : accessKnown);

    const showHousehold = Button(h, {
      label: "Show household settings",
      onPress: Message.ClickedShowHouseholdSettings(),
    });

    const loadingLines = Skeleton(h, { label: "Loading settings", kind: "text" });

    const loadingCard = () => Card(h, { children: [loadingLines] });

    const note = (text: string, role?: "alert" | "status") =>
      Text(h, { element: role ? h.p.attr("role", role) : h.p, tone: "muted", children: [text] });

    const unavailablePairing = () =>
      Card(h, {
        title: "Display pairing",
        headingLevel: 3,
        children: [
          mode === "demo" && note("Public demo. Use sample data only."),
          note("Pairing needs browser storage. Allow site data on this device and reload."),
        ],
      });

    const administrationHeading = h.h3
      .class("settings-card-heading")
      .ref(AdministrationHeading)
      .attr("tabindex", "-1")
      .attr("aria-label", "Administration")
      .children("Admin");

    const accessNotes = describesAccess && [
      mode === "protected" && note("Sign in to edit the household name, members and time zone."),
      (mode === "protected" || mode === "demo") &&
        note("Open Admin for guided setup. You can return at any time."),
      mode === "misconfigured" &&
        note("Check the server’s administrator configuration to enable household changes."),
      mode === "demo" &&
        note("Open public demo. Anyone can edit this household. Use sample data only."),
      mode === "disabled" &&
        note("Administration is off. You can still edit members and the time zone here."),
      AsyncResult.isFailure(access) &&
        note("Couldn’t check administrator access. Retrying…", "alert"),
      AsyncResult.isInitial(access) && note("Checking administrator access…", "status"),
    ];

    const heldNote = held && note("Household settings didn’t all load in time.", "status");

    const administrationLink = Button(h, {
      label: "Open",
      accessibleLabel: "Open household administration",
      href: AppRoute.Admin.href({
        search: { view: h.props.boardView, density: h.props.wall ? "wall" : undefined },
      }),
    });

    const administrationCard = Card(h, {
      children: [
        Row(h, {
          justify: "end",
          grow: "first",
          children: [administrationHeading, administrationLink],
        }),
        ...(accessNotes || []),
        heldNote,
        held && Row(h, { justify: "end", children: [showHousehold] }),
      ],
    });

    const serverStatus = note(
      AsyncResult.match(h.queries.health, {
        onInitial: () => "Connecting…",
        onFailure: () => "Server unavailable",
        onSuccess: ({ value }) => `Connected · ${value.database}`,
      }),
      "status",
    );

    const aboutCard = Card(h, {
      title: "About",
      children: [serverStatus, note(`App version ${webPackage.version}`)],
    });

    const header = PageHeader(h, { title: "Settings" });

    const household = Section(h, {
      title: "Shared",
      children: [
        administrationCard,
        localEditors &&
          h.div
            .key("household-cards")
            .attr("hidden", cards === "drawn" ? undefined : "")
            .children(
              Stack(h, {
                gap: "large",
                children: [
                  HouseholdSettings(h, {
                    props: {
                      live: false,
                      headingLevel: 3,
                      ...(members !== undefined && { members }),
                    },
                  }),
                  HouseholdTimeZoneSettings(h, {
                    props: { ...h.props.householdTimeZone, headingLevel: 3 },
                  }),
                ],
              }),
            ),
        h.div
          .key("lower-cards")
          .attr("hidden", showsLowerCards ? undefined : "")
          .children(
            Stack(h, {
              gap: "large",
              children: [
                RecognitionSettings(h, {
                  props: { timeZone: h.props.timeZone },
                }),
                RewardsSettings(h, {
                  props: { locale, timeZone: h.props.timeZone, headingLevel: 3 },
                }),
                AllowanceSettings(h, {
                  props: {
                    headingLevel: 3,
                    locale,
                    timeZone: h.props.timeZone ?? h.props.householdTimeZone.deviceTimeZone,
                  },
                }),
                CalendarSettings(h, {
                  props: { headingLevel: 3, live: true, timeZone: h.props.timeZone },
                }),
                CountdownSettings(h, {
                  props: {
                    locale,
                    timeZone: h.props.timeZone ?? h.props.householdTimeZone.deviceTimeZone,
                  },
                }),
                WeatherSettings(h, {}),
              ],
            }),
          ),
      ],
    });

    const display = Section(h, {
      title: "This device",
      children: [
        DisplaySettings(h, { props: { id: h.props.displayId ?? null } }),
        AppearanceSettings(h, {
          key: h.props.displayId ?? "loading-appearance",
          props: {
            id: h.props.displayId ?? null,
            unavailable: h.props.appearanceUnavailable === true,
            fallback: h.props.appearance ?? defaultDisplayAppearance,
          },
        }),
        NightScheduleSettings(h, {}),
        ScreensaverSettings(h, {
          key: h.props.displayId ?? "loading-screensaver",
          props: {
            id: h.props.displayId ?? null,
            unavailable: h.props.appearanceUnavailable === true,
          },
        }),
        PrivatePhotoSettings(h, {
          key: h.props.displayId ?? "no-private-photo-display",
          props: { id: h.props.displayId ?? null },
        }),
        ReminderSettings(h, {
          key: h.props.displayId ?? "loading-reminder-settings",
          props: {
            headingLevel: 3,
            id: h.props.displayId ?? null,
            unavailable: h.props.appearanceUnavailable === true,
          },
        }),
        h.props.displayId &&
          WallSettings(h, {
            key: h.props.displayId,
            props: {
              id: h.props.displayId,
              availability: !AsyncResult.isSuccess(access)
                ? "unknown"
                : access.value.mode === "protected" && access.value.householdPhotos === true
                  ? "enabled"
                  : "disabled",
            },
          }),
        (mode === "demo" || mode === "protected") &&
          (h.props.displayId
            ? PairingSettings(h, {
                key: h.props.displayId,
                props: { id: h.props.displayId, demo: mode === "demo" },
              })
            : h.props.appearanceUnavailable && unavailablePairing()),
      ],
    });

    return page.children(
      h.div.class("settings-header").children(header),
      Stack(h, {
        gap: "xlarge",
        children: [
          household,
          h.div
            .key("display-cards")
            .attr("hidden", showsLowerCards ? undefined : "")
            .children(Stack(h, { gap: "xlarge", children: [display, aboutCard] })),
          !showsLowerCards &&
            h.div
              .key("loading-cards")
              .class("settings-loading-cards")
              .children(
                Stack(h, {
                  gap: "large",
                  children: [
                    loadingCard(),
                    h.div.attr("aria-hidden", "true").children(loadingCard()),
                    h.div.attr("aria-hidden", "true").children(loadingCard()),
                  ],
                }),
              ),
        ],
      }),
    );
  },
});

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide([
    GetHealth.layer.pipe(Layer.provide(SystemApi.layer)),
    GetAdminAccess.layer.pipe(Layer.provide(AdminApi.layer)),
    ListMembers.layer.pipe(Layer.provide(MembersApi.layer)),
    GetReminderSettings.layer.pipe(Layer.provide(RemindersApi.layer)),
    GetWeatherSettings.layer.pipe(Layer.provide(WeatherApi.layer)),
    ListCalendars.layer.pipe(Layer.provide(CalendarApi.layer)),
    ListIcsFeedAliases.layer.pipe(Layer.provide(CalendarFeedsApi.layer)),
  ]),
);
