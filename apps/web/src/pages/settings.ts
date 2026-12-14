import { GetHealth } from "#queries/get-health";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import webPackage from "../../package.json" with { type: "json" };
import { DisplaySettings } from "../display/display-settings.ts";
import { NightScheduleSettings } from "../display/night-schedule-settings.ts";
import { CalendarSettings } from "../calendar/calendar-settings.ts";
import { CountdownSettings } from "../countdowns/countdown-settings.ts";
import { HouseholdSettings } from "../household/household-settings.ts";
import { RecognitionSettings } from "../household/recognition-settings.ts";
import { SystemApi } from "../services/api.ts";
import { WeatherSettings } from "../weather/weather-settings.ts";

export const SettingsPageNoDeps = Html.component({
  name: "SettingsPage",
  props: Schema.Struct({ wall: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({ locale: Schema.String }),
  message: Schema.Never,
  queries: { health: { query: GetHealth, args: () => ({}) } },
}).make({
  init: () => ({ locale: Intl.DateTimeFormat().resolvedOptions().locale }),
  update: {},
  head: () => [Head.title("Settings · fridgedoor")],
  view: (h, { locale }) =>
    h.div.class("settings-page").children(
      h.h1("Settings"),
      HouseholdSettings(h, { props: { live: false } }),
      RecognitionSettings(h, { props: { wall: h.props.wall === true } }),
      CalendarSettings(h, { props: { live: true } }),
      CountdownSettings(h, { props: { locale } }),
      DisplaySettings(h, {}),
      NightScheduleSettings(h, {}),
      WeatherSettings(h, {}),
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
    ),
});

export const SettingsPage = SettingsPageNoDeps.pipe(
  Component.provide(GetHealth.layer.pipe(Layer.provide(SystemApi.layer))),
);
