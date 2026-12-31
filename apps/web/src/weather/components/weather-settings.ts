import { readWaiting } from "#api/queries/retry-failed-read";
import { GetWeatherSettings } from "../queries/get-weather-settings.ts";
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
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Field, type FieldGroupControl } from "#components/ui/field";
import { Grid } from "#components/ui/grid";
import { Input } from "#components/ui/input";
import { Row } from "#components/ui/row";
import { Select } from "#components/ui/select";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { WeatherApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";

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

const units = [
  { value: "celsius", label: "Celsius (°C)" },
  { value: "fahrenheit", label: "Fahrenheit (°F)" },
] as const;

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
    clearing: Schema.Boolean,
    issue: Schema.NullOr(Issue),
  }),
  message: Message,
  restore: false,
  queries: { settings: { query: GetWeatherSettings, args: () => ({}) } },
}).make({
  init: () => ({ draft: null, pending: null, saving: false, clearing: false, issue: null }),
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
        : $.evolve({ saving: true, clearing: clearLocation, pending: payload, issue: null }).run(
            save(payload),
          );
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
  view: (h, { draft, pending, saving, clearing, issue }) => {
    const result = h.queries.settings;

    if (AsyncResult.isInitial(result)) return View.text("");

    if (AsyncResult.isFailure(result)) {
      const loadAlert = Alert(h, {
        tone: "danger",
        message: "Couldn’t load weather settings.",
        action: Button(h, {
          label: "Try again",
          accessibleLabel: "Try again to load weather settings",
          disabled: readWaiting(result),
          onPress: Message.ReceivedSettingsChange(),
        }),
      });

      return Card(h, { title: "Weather", headingLevel: 3, children: [loadAlert] });
    }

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

    const coordinate = (group: FieldGroupControl, key: "latitude" | "longitude", label: string) =>
      Field(h, {
        key,
        label,
        memberOf: group,
        control: (field) =>
          Input(h, {
            field,
            value: form[key],
            onInput: (value) => Message.EditedWeather({ edits: { [key]: value } }),
          }),
      });

    const coordinatesField = Field(h, {
      key: "coordinates",
      label: "Coordinates",
      labelHidden: true,
      hint: "Use decimal degrees with up to one decimal place. Use a minus sign for south and west.",
      disabled: locked,
      kind: "group",
      control: (group) =>
        Grid(h, {
          element: group.group(h.div),
          minColumn: "medium",
          children: [
            coordinate(group, "latitude", "Latitude"),
            coordinate(group, "longitude", "Longitude"),
          ],
        }),
    });

    const unitField = Field(h, {
      key: "unit",
      label: "Temperature",
      disabled: locked,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          value: form.unit,
          options: units,
          onSelect: (unit) => Message.EditedWeather({ edits: { unit } }),
        }),
    });

    const rangeNote =
      !locked &&
      draft !== null &&
      payload === null &&
      Text(h, {
        tone: "muted",
        children: [
          "Enter latitude from −90 to 90 and longitude from −180 to 180, each with up to one decimal place.",
        ],
      });

    const saveButton = Button(h, {
      label: "Save",
      accessibleLabel: "Save weather settings",
      type: "submit",
      pending: saving && !clearing,
      disabled: locked || result.waiting || payload === null,
    });

    const clearButton =
      saved.location !== null &&
      Button(h, {
        label: "Clear",
        accessibleLabel: "Clear weather location",
        pending: saving && clearing,
        disabled: locked || readWaiting(result),
        onPress: Message.SubmittedWeather({ clearLocation: true }),
      });

    const conflictAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: conflict ? "Weather settings changed on another display." : undefined,
    });

    const saveAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        !conflict && issue === "unconfirmed"
          ? "Couldn’t confirm the save."
          : issue === "invalid"
            ? "Check the coordinates and try again."
            : issue === "disabled"
              ? "Weather configuration is disabled."
              : undefined,
    });

    const retryButton =
      !conflict &&
      Button(h, {
        label: "Retry",
        accessibleLabel: "Retry save",
        disabled: readWaiting(result),
        onPress: Message.ClickedRetrySave(),
      });

    const useSavedButton = Button(h, {
      label: "Use saved",
      accessibleLabel: "Use saved settings",
      disabled: readWaiting(result),
      onPress: Message.ClickedUseSavedSettings(),
    });

    return Card(h, {
      title: "Weather",
      headingLevel: 3,
      children: [
        Text(h, {
          tone: "muted",
          children: [
            saved.location === null ? "Weather is off." : "Weather is on for all displays.",
          ],
        }),
        Text(h, {
          tone: "muted",
          children: [
            "Ask an adult to choose an approximate location for all displays. Anyone who can reach this household’s unauthenticated API can see and change the saved coordinates. The server sends them to Open-Meteo for forecasts. Open-Meteo may keep them in logs for up to 90 days. Older household backups can retain them after you clear the location.",
          ],
        }),
        Stack(h, {
          element: h.form.on("submit", Message.SubmittedWeather({ clearLocation: false }), {
            preventDefault: true,
          }),
          children: [
            coordinatesField,
            unitField,
            rangeNote,
            Row(h, { justify: "end", gap: "small", children: [clearButton, saveButton] }),
          ],
        }),
        saving &&
          Text(h, {
            element: h.p.attr("role", "status"),
            tone: "muted",
            children: ["Saving weather settings…"],
          }),
        conflictAlert,
        saveAlert,
        (conflict || pending !== null) &&
          !saving &&
          Row(h, { justify: "end", gap: "small", children: [useSavedButton, retryButton] }),
      ],
    });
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
