import { WallSettings } from "../photos/wall-settings.ts";
import { AllowanceSettings } from "../allowances/allowance-settings.ts";
import { RewardsSettings } from "../household/rewards-settings.ts";
import { GetAdminAccess } from "#queries/get-admin-access";
import { GetHealth } from "#queries/get-health";
import { ListCalendars } from "#queries/calendar";
import { ListIcsFeedAliases } from "#queries/list-ics-feed-aliases";
import { GetReminderSettings } from "#queries/get-reminder-settings";
import { ListMembers } from "#queries/list-members";
import { GetWeatherSettings } from "#queries/weather";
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
import { Button } from "../components/ui/button.ts";
import { Card } from "../components/ui/card.ts";
import { LinkButton } from "../components/ui/link-button.ts";
import { PageHeader } from "../components/ui/page-header.ts";
import { Row } from "#components/ui/row";
import { Section } from "#components/ui/section";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Skeleton } from "../components/ui/skeleton.ts";
import { AppearanceSettings } from "../display/appearance-settings.ts";
import { DisplaySettings } from "../display/display-settings.ts";
import { NightScheduleSettings } from "../display/night-schedule-settings.ts";
import { PairingSettings } from "../display/pairing-settings.ts";
import { PrivatePhotoSettings } from "../display/private-photo-settings.ts";
import { ScreensaverSettings } from "../display/screensaver-settings.ts";
import { CalendarSettings } from "../calendar/calendar-settings.ts";
import { CountdownSettings } from "../countdowns/countdown-settings.ts";
import { HouseholdTimeZoneSettings } from "../household/household-time-zone-settings.ts";
import { HouseholdTimeZoneState } from "../household/household-time-zone-scope.ts";
import { HouseholdSettings } from "../household/household-settings.ts";
import { RecognitionSettings } from "../household/recognition-settings.ts";
import { ReminderSettings } from "../reminders/reminder-settings.ts";
import { AppRoute } from "../routes.ts";
import {
  AdminApi,
  CalendarApi,
  CalendarFeedsApi,
  MembersApi,
  RemindersApi,
  SystemApi,
  WeatherApi,
} from "../services/api.ts";
import { WeatherSettings } from "../weather/weather-settings.ts";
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

const AdministrationHeading = Html.ref("SettingsAdministrationHeading", "h2");

/**
 * What the household cards can do with the reads so far: draw at their final
 * height, wait for an answer, or be held after a failed one. Members and the
 * time zone only have a card where anyone can edit them.
 */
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

/**
 * Whether the reads that size a lower card have all answered, so the lower cards
 * can draw at their final height. `null` stands for a read this device can't
 * make. A failed read has answered too.
 */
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

    const administrationHeading = h.h2
      .class("settings-card-heading")
      .ref(AdministrationHeading)
      .attr("tabindex", "-1")
      .children("Administration");

    const accessNotes = describesAccess && [
      mode === "protected" && note("Sign in to edit the household name, members and time zone."),
      (mode === "protected" || mode === "demo") &&
        note("Open household administration for guided setup. You can return at any time."),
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

    const administrationLink = LinkButton(h, {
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
                CalendarSettings(h, { props: { live: true, timeZone: h.props.timeZone } }),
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
            : h.props.appearanceUnavailable &&
              h.div.class("settings-card").children(
                Card(h, {
                  title: "Display pairing",
                  children: [
                    mode === "demo" && note("Public demo. Use sample data only."),
                    note(
                      "Pairing needs browser storage. Allow site data on this device and reload.",
                    ),
                  ],
                }),
              )),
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
