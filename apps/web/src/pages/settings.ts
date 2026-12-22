import { AllowanceSettings } from "../allowances/allowance-settings.ts";
import { RewardsSettings } from "../household/rewards-settings.ts";
import { GetAdminAccess } from "#queries/get-admin-access";
import { GetHealth } from "#queries/get-health";
import {
  defaultDisplayAppearance,
  DisplayColorScheme,
  DisplayId,
  DisplayPalette,
} from "@fridgedoor/domain/displays";
import { Layer, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import webPackage from "../../package.json" with { type: "json" };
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
import { AdminApi, SystemApi } from "../services/api.ts";
import { WeatherSettings } from "../weather/weather-settings.ts";
import "./settings.css";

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
  model: Schema.Struct({ locale: Schema.String }),
  message: Schema.Never,
  queries: {
    access: { query: GetAdminAccess, args: () => ({}) },
    health: { query: GetHealth, args: () => ({}) },
  },
}).make({
  init: () => ({ locale: Intl.DateTimeFormat().resolvedOptions().locale }),
  update: {},
  head: () => [Head.title("Settings · fridgedoor")],
  view: (h, { locale }) => {
    const page = h.div
      .class("settings-page")
      .attr("data-density", h.props.wall ? "wall" : undefined);

    const access = h.queries.access;
    const mode = Option.getOrNull(AsyncResult.value(access))?.mode;
    const localEditors = mode === "demo" || mode === "disabled";

    return page.children(
      h.h1("Settings"),
      h.section.class("settings-panel").children(
        h.h2("Administration"),
        mode === "protected" && h.p("Sign in to edit the household name, members and time zone."),
        (mode === "protected" || mode === "demo") &&
          h.p("Open household administration for guided setup. You can return at any time."),
        mode === "misconfigured" &&
          h.p("Check the server’s administrator configuration to enable household changes."),
        mode === "demo" &&
          h.p("Open public demo. Anyone can edit this household. Use sample data only."),
        mode === "disabled" &&
          h.p("Administration is off. You can still edit members and the time zone here."),
        AsyncResult.isFailure(access) &&
          h.p.attr("role", "alert").children("Couldn’t check administrator access. Retrying…"),
        AsyncResult.isInitial(access) &&
          h.p.attr("role", "status").children("Checking administrator access…"),
        h.a
          .class("editor-button admin-link")
          .attr(
            "href",
            AppRoute.Admin.href({
              search: { view: h.props.boardView, density: h.props.wall ? "wall" : undefined },
            }),
          )
          .children("Household administration"),
      ),
      localEditors && HouseholdSettings(h, { props: { live: false } }),
      localEditors && HouseholdTimeZoneSettings(h, { props: h.props.householdTimeZone }),
      RecognitionSettings(h, {
        props: { wall: h.props.wall === true, timeZone: h.props.timeZone },
      }),
      RewardsSettings(h, {
        props: { locale, wall: h.props.wall === true, timeZone: h.props.timeZone },
      }),
      AllowanceSettings(h, {
        props: {
          locale,
          wall: h.props.wall === true,
          timeZone: h.props.timeZone ?? h.props.householdTimeZone.deviceTimeZone,
        },
      }),
      CalendarSettings(h, { props: { live: true, timeZone: h.props.timeZone } }),
      CountdownSettings(h, { props: { locale } }),
      DisplaySettings(h, {}),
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
      WeatherSettings(h, {}),
      ReminderSettings(h, {
        key: h.props.displayId ?? "loading-reminder-settings",
        props: {
          id: h.props.displayId ?? null,
          unavailable: h.props.appearanceUnavailable === true,
        },
      }),
      AsyncResult.isSuccess(access) &&
        (mode === "demo" || mode === "protected") &&
        (h.props.displayId
          ? PairingSettings(h, {
              key: h.props.displayId,
              props: { id: h.props.displayId, demo: mode === "demo" },
            })
          : h.props.appearanceUnavailable &&
            h.section
              .class("settings-panel")
              .children(
                h.h2("Display pairing"),
                mode === "demo" && h.p("Public demo. Use sample data only."),
                h.p("Pairing needs browser storage. Allow site data on this device and reload."),
              )),
      h.section.class("settings-panel").children(
        h.h2("About"),
        h.p.attr("role", "status").children(
          AsyncResult.match(h.queries.health, {
            onInitial: () => "Connecting…",
            onFailure: () => "Server unavailable",
            onSuccess: ({ value }) => `Connected · ${value.database}`,
          }),
        ),
        h.p(`App version ${webPackage.version}`),
      ),
    );
  },
});

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide([
    GetHealth.layer.pipe(Layer.provide(SystemApi.layer)),
    GetAdminAccess.layer.pipe(Layer.provide(AdminApi.layer)),
  ]),
);
