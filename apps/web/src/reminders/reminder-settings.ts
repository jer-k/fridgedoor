import { GetReminderSettings } from "#queries/get-reminder-settings";
import { DisplayId } from "@fridgedoor/domain/displays";
import {
  ReminderSettings as SavedSettings,
  ReminderSettingsWrite,
  defaultReminderOptions,
} from "@fridgedoor/domain/reminders";
import { Effect, Layer, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { RemindersApi } from "../services/api.ts";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Checkbox } from "#components/ui/checkbox";
import { Field } from "#components/ui/field";
import { NumberInput } from "#components/ui/number-input";
import { Switch } from "#components/ui/switch";
import { TimeInput } from "#components/ui/time-input";
import "./reminders.css";

const Draft = Schema.Struct({
  version: SavedSettings.fields.version,
  enabled: Schema.Boolean,
  eventAlerts: Schema.Boolean,
  lead: Schema.String,
  departures: Schema.Boolean,
  chores: Schema.Boolean,
  quiet: Schema.Boolean,
  quietExceptions: SavedSettings.fields.quietExceptions,
  start: Schema.String,
  end: Schema.String,
});

type Draft = typeof Draft.Type;

export const ReminderSettingsMessage = UiSchema.TaggedEnum({
  ChangedToggle: {
    field: Schema.Literals(["enabled", "eventAlerts", "departures", "chores", "quiet"]),
    checked: Schema.Boolean,
  },
  ChangedException: {
    kind: Schema.Literals(["event", "departure", "chore"]),
    checked: Schema.Boolean,
  },
  ChangedField: { field: Schema.Literals(["lead", "start", "end"]), value: Schema.String },
  SubmittedSettings: {},
  ReceivedSettings: {},
  ClickedUseSaved: {},
  ClickedRetry: {},
  FinishedSave: {
    saved: Schema.NullOr(SavedSettings),
    issue: Schema.NullOr(Schema.Literals(["conflict", "unconfirmed"])),
  },
});

const Message = ReminderSettingsMessage;

const decode = Schema.decodeUnknownOption(ReminderSettingsWrite);

const equivalent = Schema.toEquivalence(ReminderSettingsWrite);

const saveButton = Html.ref("SaveReminderSettings", "button");

const focusSave = HtmlCommand.focus(saveButton, () => Component.noop);

function draftFrom(saved: Omit<typeof SavedSettings.Type, "id">): Draft {
  return {
    version: saved.version,
    enabled: saved.enabled,
    eventAlerts: saved.eventLeadMinutes !== null,
    lead: String(saved.eventLeadMinutes ?? 15),
    departures: saved.departures,
    chores: saved.chores,
    quiet: saved.quietHours !== null,
    quietExceptions: saved.quietExceptions,
    start: saved.quietHours?.start ?? "22:00",
    end: saved.quietHours?.end ?? "07:00",
  };
}

function writeFrom(draft: Draft) {
  return decode({
    version: draft.version,
    enabled: draft.enabled,
    eventLeadMinutes: draft.eventAlerts ? Number(draft.lead) : null,
    departures: draft.departures,
    chores: draft.chores,
    quietExceptions: draft.quietExceptions,
    quietHours: draft.quiet ? { start: draft.start, end: draft.end } : null,
  });
}

export class SaveReminderSettings extends Command.Service<SaveReminderSettings>()(
  "reminders/SaveSettings",
  {
    args: { id: DisplayId, payload: ReminderSettingsWrite },
    success: Message.cases.FinishedSave,
    invalidates: ({ id }) => [GetReminderSettings.entry({ id })],
    writes: ({ saved }) =>
      saved === null ? [] : [GetReminderSettings.set({ id: saved.id }, saved)],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      RemindersApi,
      (api) =>
        ({ id, payload }) =>
          api.reminders.updateSettings({ params: { id }, payload }).pipe(
            Effect.timeout("5 seconds"),
            Effect.match({
              onSuccess: (saved) => Message.FinishedSave({ saved, issue: null }),
              onFailure: (error) =>
                Message.FinishedSave({
                  saved: null,
                  issue: Predicate.isTagged("Conflict")(error) ? "conflict" : "unconfirmed",
                }),
            }),
          ),
    ),
  );
}

const RefreshSettings = Command.make(
  "reminders/RefreshSettings",
  { args: { id: DisplayId } },
  ({ id }) => GetReminderSettings.invalidate({ id }),
);

export function ReminderSwitch<M>(
  h: Html.H<M>,
  label: string,
  checked: boolean,
  disabled: boolean,
  changed: (checked: boolean) => M,
) {
  return h.label.class("reminder-toggle").children(
    h.input
      .attrs({ type: "checkbox", role: "switch" })
      .checked(checked)
      .disabled(disabled)
      .on("change", ({ checked }) => changed(checked)),
    h.span(label),
  );
}

export const ReminderSettingsNoDeps = Html.component({
  name: "ReminderSettings",
  props: Schema.Struct({ id: Schema.NullOr(DisplayId), unavailable: Schema.Boolean }),
  model: Schema.Struct({
    draft: Schema.NullOr(Draft),
    issue: Message.cases.FinishedSave.fields.issue,
    saving: Schema.Boolean,
  }),
  message: Message,
  restore: false,
  queries: {
    settings: {
      query: GetReminderSettings,
      args: ({ props }) => (props.id === null ? undefined : { id: props.id }),
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting ? Message.ReceivedSettings() : undefined,
    },
  },
}).make({
  init: () => ({ draft: null, issue: null, saving: false }),
  update: {
    ReceivedSettings: ($) => {
      const { draft, saving } = $.model;
      const result = $.queries.settings;

      if (draft === null || saving || !AsyncResult.isSuccess(result)) return $.model;

      const saved = result.value;
      const write = writeFrom({ ...draft, version: saved.version });

      return Option.isSome(write) && equivalent(write.value, saved)
        ? $.evolve({ draft: null, issue: null })
        : $.model;
    },
    ChangedField: ($, { field, value }) => {
      const saved = Option.getOrNull(AsyncResult.value($.queries.settings));
      const draft = $.model.draft ?? (saved === null ? null : draftFrom(saved));

      if (draft === null || $.model.saving) return $.model;

      const next = { ...draft, [field]: value };
      const write = writeFrom(next);

      return $.evolve({
        draft:
          saved !== null && Option.isSome(write) && equivalent(write.value, saved) ? null : next,
      });
    },
    ChangedToggle: ($, { field, checked }) => {
      const saved = Option.getOrNull(AsyncResult.value($.queries.settings));
      const draft = $.model.draft ?? (saved === null ? null : draftFrom(saved));

      if (draft === null || $.model.saving) return $.model;

      const next = { ...draft, [field]: checked };
      const write = writeFrom(next);

      return $.evolve({
        draft:
          saved !== null && Option.isSome(write) && equivalent(write.value, saved) ? null : next,
      });
    },
    ChangedException: ($, { kind, checked }) => {
      const saved = Option.getOrNull(AsyncResult.value($.queries.settings));
      const draft = $.model.draft ?? (saved === null ? null : draftFrom(saved));

      if (draft === null || $.model.saving) return $.model;

      const next = { ...draft, quietExceptions: { ...draft.quietExceptions, [kind]: checked } };
      const write = writeFrom(next);

      return $.evolve({
        draft:
          saved !== null && Option.isSome(write) && equivalent(write.value, saved) ? null : next,
      });
    },
    SubmittedSettings: ($) => {
      const { draft, saving, issue } = $.model;
      const result = $.queries.settings;

      if (
        draft === null ||
        saving ||
        issue === "conflict" ||
        !AsyncResult.isSuccess(result) ||
        draft.version !== result.value.version
      )
        return $.model;

      const payload = writeFrom(draft);

      return Option.isSome(payload) && !equivalent(payload.value, result.value)
        ? $.evolve({ saving: true, issue: null }).run(
            SaveReminderSettings.make({ id: result.value.id, payload: payload.value }),
          )
        : $.model;
    },
    ClickedUseSaved: ($) => $.evolve({ draft: null, issue: null }).run(focusSave),
    ClickedRetry: ($) =>
      $.props.id === null || $.queries.settings.waiting
        ? $.model
        : $.run(RefreshSettings.make({ id: $.props.id }).pipe(Command.asNoop)),
    FinishedSave: ($, { issue }) =>
      $.evolve({ saving: false, issue, draft: issue === null ? null : $.model.draft }),
  },
  view: (h, { draft, saving, issue }) => {
    const result = h.queries.settings;
    const saved = Option.getOrNull(AsyncResult.value(result));
    const choices = draft ?? (saved === null ? null : draftFrom(saved));
    const current = AsyncResult.isSuccess(result);
    const loading = AsyncResult.isInitial(result) && !h.props.unavailable;

    const shown =
      choices ?? (loading ? draftFrom({ version: 0, ...defaultReminderOptions }) : null);

    const disabled = saving || !current;

    const conflict =
      draft !== null && saved !== null && (issue === "conflict" || draft.version !== saved.version);

    const payload = choices === null ? Option.none() : writeFrom(choices);
    const invalid = Option.isNone(payload);

    const dirty =
      draft !== null && saved !== null && (invalid || !equivalent(payload.value, saved));

    const tick = (field: typeof Message.cases.ChangedToggle.Type.field, label: string) =>
      Field(h, {
        key: field,
        label,
        disabled,
        kind: "checkbox",
        control: (control) =>
          Checkbox(h, {
            field: control,
            key: field,
            checked: shown?.[field] ?? false,
            onToggle: (checked) => Message.ChangedToggle({ field, checked }),
          }),
      });

    const exception = (kind: keyof Draft["quietExceptions"], label: string, available: boolean) =>
      Field(h, {
        key: kind,
        label,
        disabled: disabled || !available,
        kind: "switch",
        control: (control) =>
          Switch(h, {
            field: control,
            checked: shown?.quietExceptions[kind] ?? false,
            onToggle: (checked) => Message.ChangedException({ kind, checked }),
          }),
      });

    const time = (key: "start" | "end", label: string) =>
      Field(h, {
        key,
        label,
        disabled,
        kind: "popup",
        control: (control) =>
          TimeInput(h, {
            field: control,
            value: shown?.[key] ?? null,
            required: true,
            onChange: (value) => Message.ChangedField({ field: key, value: value ?? "" }),
          }),
      });

    const enabledField = tick("enabled", "Enable reminders on this display");
    const eventsField = tick("eventAlerts", "Upcoming timed events");
    const departuresField = tick("departures", "Time to leave");
    const choresField = tick("chores", "Chores that are due");
    const quietField = tick("quiet", "Quiet hours on this display");

    const leadField = Field(h, {
      key: "lead",
      label: "Minutes before an event",
      disabled,
      control: (control) =>
        NumberInput(h, {
          field: control,
          value: shown === null || shown.lead === "" ? null : Number(shown.lead),
          min: 1,
          max: 1440,
          required: true,
          onChange: (value) =>
            Message.ChangedField({ field: "lead", value: value === null ? "" : String(value) }),
        }),
    });

    const startField = time("start", "Quiet hours start");
    const endField = time("end", "Quiet hours end");
    const eventException = exception("event", "Upcoming events", shown?.eventAlerts ?? false);
    const departureException = exception("departure", "Time to leave", shown?.departures ?? false);
    const choreException = exception("chore", "Chores", shown?.chores ?? false);

    const sameTimesAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        shown !== null && shown.start === shown.end
          ? "Choose different start and end times."
          : undefined,
    });

    const saveAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: conflict
        ? "Reminders changed on another tab or device. Load the saved settings before editing again."
        : issue === "unconfirmed"
          ? "Couldn’t confirm the save. Your choices are still here."
          : undefined,
    });

    const useSavedButton =
      (dirty || conflict) &&
      !saving &&
      Button(h, {
        key: "discard",
        label: conflict ? "Use saved settings" : "Discard changes",
        onPress: Message.ClickedUseSaved(),
      });

    const save = Button(h, {
      key: "save",
      label: "Save reminders",
      variant: "primary",
      type: "submit",
      ref: saveButton,
      pending: saving,
      disabled: !current || !dirty || conflict || invalid,
    });

    const retryButton = Button(h, {
      label: "Retry loading reminders",
      pending: result.waiting,
      onPress: Message.ClickedRetry(),
    });

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: h.props.unavailable
        ? "Display storage is unavailable. Allow site storage and reload Settings."
        : AsyncResult.isFailure(result)
          ? "Couldn’t load reminder settings."
          : undefined,
      action: h.props.unavailable ? undefined : retryButton,
    });

    const form =
      shown !== null &&
      h.form
        .class("reminder-form")
        .on("submit", Message.SubmittedSettings(), { preventDefault: true })
        .children(
          h.div
            .class("reminder-fields")
            .children(
              enabledField,
              eventsField,
              shown.eventAlerts && leadField,
              departuresField,
              choresField,
              quietField,
              shown.quiet &&
                h.div
                  .class("reminder-quiet")
                  .children(
                    h.p
                      .class("settings-card-note")
                      .children(
                        "Quiet hours follow this device’s clock. Set an earlier end time to continue after midnight.",
                      ),
                    h.div.class("editor-grid").children(startField, endField),
                    sameTimesAlert,
                    h.fieldset
                      .class("reminder-fields reminder-exceptions")
                      .children(
                        h.legend("Allow during quiet hours"),
                        eventException,
                        departureException,
                        choreException,
                      ),
                  ),
            ),
          saveAlert,
          saving &&
            h.p.class("settings-card-note").attr("role", "status").children("Saving reminders…"),
          h.div.class("reminder-settings-actions").children(useSavedButton, save),
        );

    return h.div
      .class("settings-card reminder-settings")
      .attrs({ role: "group", "aria-label": "Reminders", tabindex: "-1" })
      .onMount(
        KeepPanelFocus({
          controls: [
            ...(AsyncResult.isFailure(result) ? ["retry"] : []),
            ...(saving ? ["saving"] : []),
            ...(choices?.eventAlerts ? ["lead"] : []),
            ...(choices?.quiet ? ["quiet"] : []),
            ...((dirty || conflict) && !saving ? ["discard"] : []),
          ],
        }),
      )
      .children(
        Card(h, {
          title: "Reminders",
          children: [
            h.p
              .class("settings-card-note")
              .children(
                "Reminders appear while this app is open. Tabs in this browser profile share snoozes and dismissals. Allowed reminders can wake this display from the dim clock or photo screensaver.",
              ),
            loading &&
              h.p
                .class("settings-card-status")
                .attr("role", "status")
                .children("Loading reminders…"),
            form,
            loadAlert,
          ],
        }),
      );
  },
});

export const ReminderSettings = ReminderSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetReminderSettings.layer, SaveReminderSettings.layer).pipe(
      Layer.provide(RemindersApi.layer),
    ),
  ),
);
