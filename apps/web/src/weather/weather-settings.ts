import { readWaiting } from "#queries/retry-failed-read";
import { GetWeatherSettings } from "#queries/weather";
import {
  WeatherLocation,
  WeatherSettings as Settings,
  WeatherSettingsWrite,
  WeatherUnit,
} from "@fridgedoor/domain/weather";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { WeatherApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./weather-settings.css";

const Draft = Schema.Struct({
  version: Settings.fields.version,
  unit: WeatherUnit,
  latitude: Schema.String,
  longitude: Schema.String,
});

const Issue = Schema.Literals(["conflict", "unconfirmed", "invalid", "disabled"]);

const Message = UiSchema.TaggedEnum({
  EditedWeather: {
    edits: Draft.mapFields(({ unit, latitude, longitude }) => ({
      unit: Schema.optionalKey(unit),
      latitude: Schema.optionalKey(latitude),
      longitude: Schema.optionalKey(longitude),
    })),
  },
  SubmittedWeather: { clearLocation: Schema.Boolean },
  ClickedRetrySave: {},
  ClickedUseSavedSettings: {},
  ReceivedSettingsChange: {},
  FinishedSave: { issue: Schema.NullOr(Issue) },
});

class RefreshWeatherSettings extends Command.Service<RefreshWeatherSettings>()(
  "weather/RefreshSettings",
  { args: {}, invalidates: () => [GetWeatherSettings] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class SaveWeatherSettings extends Command.Service<SaveWeatherSettings>()("weather/SaveSettings", {
  args: WeatherSettingsWrite,
  success: Message,
  invalidates: () => [GetWeatherSettings],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      WeatherApi,
      (api) => (payload) =>
        api.weather.updateSettings({ payload }).pipe(
          Effect.timeout("6 seconds"),
          Effect.match({
            onSuccess: () => Message.FinishedSave({ issue: null }),
            onFailure: (error) => {
              if (Predicate.isTagged("Conflict")(error))
                return Message.FinishedSave({ issue: "conflict" });

              if (Predicate.isTagged("InvalidWeatherSettings")(error))
                return Message.FinishedSave({ issue: "invalid" });

              if (Predicate.isTagged("WeatherConfigurationDisabled")(error))
                return Message.FinishedSave({ issue: "disabled" });

              return Message.FinishedSave({ issue: "unconfirmed" });
            },
          }),
        ),
    ),
  );
}

const isWeatherLocation = Schema.is(WeatherLocation);

const isUnit = Schema.is(WeatherUnit);

const tenths = (input: string) => {
  const value = input.trim().replace("−", "-").replace(",", ".");

  return /^[+-]?(?:\d{1,3}(?:\.\d)?|\.\d)$/.test(value) ? Math.round(Number(value) * 10) : NaN;
};

const makeDraft = ({ version, unit, location }: typeof Settings.Type): typeof Draft.Type => ({
  version,
  unit,
  latitude: location === null ? "" : (location.latitudeTenths / 10).toFixed(1),
  longitude: location === null ? "" : (location.longitudeTenths / 10).toFixed(1),
});

function payloadFor(draft: typeof Draft.Type, saved: typeof Settings.Type) {
  const { version, unit, latitude, longitude } = draft;

  if (saved.location === null && latitude.trim() === "" && longitude.trim() === "")
    return { version, unit, location: null };

  const location = { latitudeTenths: tenths(latitude), longitudeTenths: tenths(longitude) };

  return isWeatherLocation(location) ? { version, unit, location } : null;
}

function canRetry(pending: typeof WeatherSettingsWrite.Type, saved: typeof Settings.Type) {
  return (
    pending.version === saved.version ||
    (pending.version + 1 === saved.version &&
      pending.unit === saved.unit &&
      pending.location?.latitudeTenths === saved.location?.latitudeTenths &&
      pending.location?.longitudeTenths === saved.location?.longitudeTenths)
  );
}

const save = (payload: typeof WeatherSettingsWrite.Type) =>
  SaveWeatherSettings.make(payload).pipe(Command.afterRefetch("3 seconds"));

export const WeatherSettingsNoDeps = Html.component({
  name: "WeatherSettings",
  model: Schema.Struct({
    draft: Schema.NullOr(Draft),
    pending: Schema.NullOr(WeatherSettingsWrite),
    saving: Schema.Boolean,
    issue: Schema.NullOr(Issue),
  }),
  message: Message,
  restore: false,
  queries: { settings: { query: GetWeatherSettings, args: () => ({}) } },
}).make({
  init: () => ({ draft: null, pending: null, saving: false, issue: null }),
  subscriptions: () => [
    Subscription.make(
      "weather-settings-changed",
      Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedSettingsChange())),
    ),
  ],
  update: {
    EditedWeather: ($, { edits }) => {
      const { draft, saving, pending } = $.model;
      const settings = $.queries.settings;

      if (
        saving ||
        pending !== null ||
        !AsyncResult.isSuccess(settings) ||
        !settings.value.canConfigure
      )
        return $.model;

      return $.evolve({
        draft: { ...(draft ?? makeDraft(settings.value)), ...edits },
        issue: null,
      });
    },
    SubmittedWeather: ($, { clearLocation }) => {
      const { draft, saving, pending, issue } = $.model;
      const settings = $.queries.settings;

      if (
        saving ||
        pending !== null ||
        issue === "conflict" ||
        !AsyncResult.isSuccess(settings) ||
        settings.waiting ||
        !settings.value.canConfigure ||
        (draft !== null && draft.version !== settings.value.version)
      )
        return $.model;

      const { version, unit, location } = settings.value;

      const payload = clearLocation
        ? location === null
          ? null
          : { version, unit, location: null }
        : draft === null
          ? null
          : payloadFor(draft, settings.value);

      return payload === null
        ? $.model
        : $.evolve({ saving: true, pending: payload, issue: null }).run(save(payload));
    },
    ClickedRetrySave: ($) => {
      const { pending, saving } = $.model;
      const settings = $.queries.settings;

      if (
        pending === null ||
        saving ||
        !AsyncResult.isSuccess(settings) ||
        settings.waiting ||
        !settings.value.canConfigure ||
        !canRetry(pending, settings.value)
      )
        return $.model;

      return $.evolve({ saving: true, issue: null }).run(save(pending));
    },
    ClickedUseSavedSettings: ($) =>
      $.evolve({ draft: null, pending: null, issue: null }).run(RefreshWeatherSettings.make({})),
    ReceivedSettingsChange: ($) => $.run(RefreshWeatherSettings.make({})),
    FinishedSave: ($, { issue }) =>
      $.evolve({
        saving: false,
        issue,
        draft: issue === null || issue === "disabled" ? null : $.model.draft,
        pending: issue === "unconfirmed" ? $.model.pending : null,
      }),
  },
  view: (h, { draft, pending, saving, issue }) => {
    const result = h.queries.settings;

    if (AsyncResult.isInitial(result)) return View.text("");

    const heading = h.id("heading");

    if (AsyncResult.isFailure(result))
      return h.section
        .class("settings-panel weather-settings")
        .attr("aria-labelledby", heading)
        .children(
          h.h2.attr("id", heading).children("Weather"),
          h.p("Couldn’t load weather settings."),
          h.button
            .attr("type", "button")
            .disabled(readWaiting(result))
            .on("click", Message.ReceivedSettingsChange())
            .children("Retry weather settings"),
        );

    const saved = result.value;

    if (!saved.canConfigure) return View.text("");

    const form = draft ?? makeDraft(saved);
    const payload = draft === null ? null : payloadFor(draft, saved);

    const conflict =
      !saving &&
      (issue === "conflict" ||
        (pending !== null
          ? !canRetry(pending, saved)
          : draft !== null && draft.version !== saved.version));

    const locked = saving || conflict || pending !== null;
    const hint = h.id("coordinates");

    return h.section
      .class("settings-panel weather-settings")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.attr("id", heading).children("Weather"),
        h.p(saved.location === null ? "Weather is off." : "Weather is on for all displays."),
        h.p(
          "Ask an adult to choose an approximate location for all displays. Anyone who can reach this household’s unauthenticated API can see and change the saved coordinates. The server sends them to Open-Meteo for forecasts. Open-Meteo may keep them in logs for up to 90 days. Older household backups can retain them after you clear the location.",
        ),
        h.form
          .on("submit", Message.SubmittedWeather({ clearLocation: false }), {
            preventDefault: true,
          })
          .children(
            h.p
              .attr("id", hint)
              .children(
                "Use decimal degrees with up to one decimal place. Use a minus sign for south and west.",
              ),
            h.div.class("weather-fields").children(
              h.label.children(
                "Latitude",
                h.input
                  .attrs({ type: "text", "aria-describedby": hint, autocomplete: "off" })
                  .value(form.latitude)
                  .disabled(locked)
                  .on("input", ({ value }) =>
                    Message.EditedWeather({ edits: { latitude: value } }),
                  ),
              ),
              h.label.children(
                "Longitude",
                h.input
                  .attrs({ type: "text", "aria-describedby": hint, autocomplete: "off" })
                  .value(form.longitude)
                  .disabled(locked)
                  .on("input", ({ value }) =>
                    Message.EditedWeather({ edits: { longitude: value } }),
                  ),
              ),
              h.label.children(
                "Temperature",
                h.select
                  .value(form.unit)
                  .disabled(locked)
                  .on("change", ({ value }) =>
                    isUnit(value) ? Message.EditedWeather({ edits: { unit: value } }) : undefined,
                  )
                  .children(
                    h.option.attr("value", "celsius").children("Celsius (°C)"),
                    h.option.attr("value", "fahrenheit").children("Fahrenheit (°F)"),
                  ),
              ),
            ),
            !locked &&
              draft !== null &&
              payload === null &&
              h.p(
                "Enter latitude from −90 to 90 and longitude from −180 to 180, each with up to one decimal place.",
              ),
            h.div.class("weather-actions").children(
              h.button
                .attr("type", "submit")
                .disabled(locked || result.waiting || payload === null)
                .children("Save weather settings"),
              saved.location !== null &&
                h.button
                  .attr("type", "button")
                  .disabled(locked || readWaiting(result))
                  .on("click", Message.SubmittedWeather({ clearLocation: true }))
                  .children("Clear weather location"),
            ),
          ),
        saving && h.p.attr("role", "status").children("Saving weather settings…"),
        conflict &&
          h.p.attr("role", "alert").children("Weather settings changed on another display."),
        !conflict &&
          issue === "unconfirmed" &&
          h.p.attr("role", "alert").children("Couldn’t confirm the save."),
        issue === "invalid" &&
          h.p.attr("role", "alert").children("Check the coordinates and try again."),
        issue === "disabled" &&
          h.p.attr("role", "alert").children("Weather configuration is disabled."),
        (conflict || pending !== null) &&
          !saving &&
          h.div
            .class("weather-actions")
            .children(
              !conflict &&
                h.button
                  .attr("type", "button")
                  .disabled(readWaiting(result))
                  .on("click", Message.ClickedRetrySave())
                  .children("Retry save"),
              h.button
                .attr("type", "button")
                .disabled(readWaiting(result))
                .on("click", Message.ClickedUseSavedSettings())
                .children("Use saved settings"),
            ),
      );
  },
});

export const WeatherSettings = WeatherSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetWeatherSettings.layer,
      RefreshWeatherSettings.layer,
      SaveWeatherSettings.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(WeatherApi.layer)),
  ),
);
