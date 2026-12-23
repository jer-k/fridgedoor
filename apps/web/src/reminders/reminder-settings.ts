import { GetReminderSettings } from "#queries/get-reminder-settings";
import { DisplayId } from "@fridgedoor/domain/displays";
import {
  ReminderSettings as SavedSettings,
  ReminderSettingsWrite,
} from "@fridgedoor/domain/reminders";
import { Effect, Layer, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { RemindersApi } from "../services/api.ts";
import { KeepPanelFocus } from "#components/keep-panel-focus";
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

function draftFrom(saved: typeof SavedSettings.Type): Draft {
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
    const heading = h.id("heading");
    const result = h.queries.settings;
    const saved = Option.getOrNull(AsyncResult.value(result));
    const choices = draft ?? (saved === null ? null : draftFrom(saved));
    const current = AsyncResult.isSuccess(result);

    const conflict =
      draft !== null && saved !== null && (issue === "conflict" || draft.version !== saved.version);

    const payload = choices === null ? Option.none() : writeFrom(choices);
    const invalid = Option.isNone(payload);

    const dirty =
      draft !== null && saved !== null && (invalid || !equivalent(payload.value, saved));

    const toggle = (
      field: typeof Message.cases.ChangedToggle.Type.field,
      text: string,
      checked: boolean,
    ) =>
      h.label.class("reminder-toggle").children(
        h.input
          .attr("type", "checkbox")
          .checked(checked)
          .on("change", ({ checked }) => Message.ChangedToggle({ field, checked })),
        h.span(text),
      );

    const exception = (kind: keyof Draft["quietExceptions"], label: string, available: boolean) =>
      ReminderSwitch(h, label, choices?.quietExceptions[kind] ?? false, !available, (checked) =>
        Message.ChangedException({ kind, checked }),
      );

    return h.section
      .class("settings-panel reminder-settings")
      .attr("aria-labelledby", heading)
      .attr("tabindex", "-1")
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
        h.h2.attr("id", heading).children("Reminders"),
        h.p(
          "Reminders appear while this app is open. Tabs in this browser profile share snoozes and dismissals. Allowed reminders can wake this display from the dim clock or photo screensaver.",
        ),
        choices !== null &&
          h.form.on("submit", Message.SubmittedSettings(), { preventDefault: true }).children(
            h.fieldset
              .class("reminder-fields")
              .disabled(saving || !current)
              .children(
                toggle("enabled", "Enable reminders on this display", choices.enabled),

                toggle("eventAlerts", "Upcoming timed events", choices.eventAlerts),
                choices.eventAlerts &&
                  h.label.class("editor-field reminder-lead").children(
                    "Minutes before an event",
                    h.input
                      .attrs({ type: "number", min: "1", max: "1440", step: "1", required: "" })
                      .value(choices.lead)
                      .on("input", ({ value }) => Message.ChangedField({ field: "lead", value })),
                  ),
                toggle("departures", "Time to leave", choices.departures),
                toggle("chores", "Chores that are due", choices.chores),
                toggle("quiet", "Quiet hours on this display", choices.quiet),
                choices.quiet &&
                  h.div.class("reminder-quiet").children(
                    h.p(
                      "Quiet hours follow this device’s clock. Set an earlier end time to continue after midnight.",
                    ),
                    h.div.class("editor-grid").children(
                      h.label.class("editor-field").children(
                        "Quiet hours start",
                        h.input
                          .attrs({ type: "time", required: "" })
                          .value(choices.start)
                          .on("input", ({ value }) =>
                            Message.ChangedField({ field: "start", value }),
                          ),
                      ),
                      h.label.class("editor-field").children(
                        "Quiet hours end",
                        h.input
                          .attrs({ type: "time", required: "" })
                          .value(choices.end)
                          .on("input", ({ value }) =>
                            Message.ChangedField({ field: "end", value }),
                          ),
                      ),
                    ),
                    choices.start === choices.end &&
                      h.p.attr("role", "alert").children("Choose different start and end times."),
                    h.fieldset
                      .class("reminder-fields reminder-exceptions")
                      .children(
                        h.legend("Allow during quiet hours"),
                        exception("event", "Upcoming events", choices.eventAlerts),
                        exception("departure", "Time to leave", choices.departures),
                        exception("chore", "Chores", choices.chores),
                      ),
                  ),
              ),
            conflict &&
              h.p
                .attr("role", "alert")
                .children(
                  "Reminders changed on another tab or device. Load the saved settings before editing again.",
                ),
            !conflict &&
              issue === "unconfirmed" &&
              h.p
                .attr("role", "alert")
                .children("Couldn’t confirm the save. Your choices are still here."),
            saving && h.p.attr("role", "status").children("Saving reminders…"),
            h.div.class("editor-actions").children(
              (dirty || conflict) &&
                !saving &&
                h.button
                  .class("editor-button")
                  .attr("type", "button")
                  .on("click", Message.ClickedUseSaved())
                  .children(conflict ? "Use saved settings" : "Discard changes"),
              h.button
                .ref(saveButton)
                .class("editor-button reminder-primary")
                .attr("type", "submit")
                .attr(
                  "aria-disabled",
                  !current || !dirty || saving || conflict || invalid ? "true" : undefined,
                )
                .children("Save reminders"),
            ),
          ),
        h.props.unavailable
          ? h.p
              .attr("role", "alert")
              .children("Display storage is unavailable. Allow site storage and reload Settings.")
          : AsyncResult.match(result, {
              onInitial: () => h.p("Loading reminders…"),
              onSuccess: () => null,
              onFailure: () =>
                h.div.children(
                  h.p.attr("role", "alert").children("Couldn’t load reminder settings."),
                  h.button
                    .class("editor-button")
                    .attrs({ type: "button", "aria-disabled": result.waiting ? "true" : undefined })
                    .on("click", Message.ClickedRetry())
                    .children("Retry loading reminders"),
                ),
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
