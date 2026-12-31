import { GetNightSchedule } from "../queries/get-night-schedule.ts";
import {
  DisplayId,
  NightSchedule,
  NightScheduleWrite,
  defaultNightSchedule,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Grid } from "#components/ui/grid";
import { HiddenText } from "#components/ui/hidden-text";
import { Field } from "#components/ui/field";
import { Checkbox } from "#components/ui/checkbox";
import { TimeInput } from "#components/ui/time-input";
import { DisplayClient } from "../services/display-preferences.ts";
import { wallIdleMinutes } from "../services/wall-idle-preference.ts";

const Issue = Schema.Literals(["conflict", "unconfirmed"]);

const Message = UiSchema.TaggedEnum({
  EditedSchedule: {
    enabled: Schema.optional(Schema.Boolean),
    start: Schema.optional(Schema.String),
    end: Schema.optional(Schema.String),
  },
  SubmittedSchedule: {},
  ReceivedChange: {},
  ClickedReset: {},
  FinishedSave: { issue: Schema.NullOr(Issue) },
});

class RefreshNightSchedule extends Command.Service<RefreshNightSchedule>()(
  "display/RefreshNightSchedule",
  { args: {}, invalidates: () => [GetNightSchedule] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class SaveNightSchedule extends Command.Service<SaveNightSchedule>()("display/SaveNightSchedule", {
  args: { id: DisplayId, payload: NightScheduleWrite },
  success: Message,
  invalidates: () => [GetNightSchedule],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayClient,
      (client) =>
        ({ id, payload }) =>
          client.saveNightSchedule(id, payload).pipe(
            Effect.match({
              onSuccess: () => Message.FinishedSave({ issue: null }),
              onFailure: (error) =>
                Message.FinishedSave({
                  issue: Predicate.isTagged("Conflict")(error) ? "conflict" : "unconfirmed",
                }),
            }),
          ),
    ),
  );
}

const validSchedule = Schema.is(NightScheduleWrite);

export const NightScheduleSettingsNoDeps = Html.component({
  name: "NightScheduleSettings",
  model: Schema.Struct({
    draft: Schema.NullOr(
      NightSchedule.mapFields((fields) => ({
        ...fields,
        start: Schema.String,
        end: Schema.String,
      })),
    ),
    saving: Schema.Boolean,
    issue: Schema.NullOr(Issue),
  }),
  message: Message,
  restore: false,
  queries: { schedule: { query: GetNightSchedule, args: () => ({}) } },
}).make({
  init: () => ({ draft: null, saving: false, issue: null }),
  subscriptions: () => [
    Subscription.make(
      "NightScheduleChanged",
      Stream.unwrap(Effect.map(DisplayClient, (client) => client.changes)).pipe(
        Stream.as(Message.ReceivedChange()),
      ),
    ),
  ],
  update: {
    EditedSchedule: ($, edits) => {
      const { draft, saving } = $.model;
      const schedule = $.queries.schedule;

      if (saving || !AsyncResult.isSuccess(schedule)) return $.model;

      const current = draft ?? schedule.value;

      return $.evolve({
        draft: {
          ...current,
          enabled: edits.enabled ?? current.enabled,
          start: edits.start ?? current.start,
          end: edits.end ?? current.end,
        },
        issue: null,
      });
    },
    SubmittedSchedule: ($) => {
      const { draft, saving } = $.model;

      if (
        draft === null ||
        saving ||
        !validSchedule(draft) ||
        !AsyncResult.isSuccess($.queries.schedule)
      )
        return $.model;

      const { id, ...payload } = draft;

      return $.evolve({ saving: true, issue: null }).run(
        SaveNightSchedule.make({ id, payload }).pipe(Command.afterRefetch("3 seconds")),
      );
    },
    ReceivedChange: ($) => $.run(RefreshNightSchedule.make({})),
    ClickedReset: ($) => $.evolve({ draft: null, issue: null }).run(RefreshNightSchedule.make({})),
    FinishedSave: ($, { issue }) =>
      $.evolve({ saving: false, issue, draft: issue === null ? null : $.model.draft }),
  },
  view: (h, { draft, saving, issue }) => {
    const result = h.queries.schedule;
    const saved = AsyncResult.getOrElse(result, () => null);
    const schedule = draft ?? saved ?? defaultNightSchedule;
    const disabled = saving || !AsyncResult.isSuccess(result);
    const invalid = draft !== null && !validSchedule(draft);

    const updated =
      !saving &&
      draft !== null &&
      saved !== null &&
      (draft.id !== saved.id || draft.version !== saved.version);

    const enabledField = Field(h, {
      key: "enabled",
      label: "Enable dim clock",
      hint: `Show a dim clock during these hours after ${wallIdleMinutes} minutes of inactivity in wall mode. Times follow this display’s local time zone.`,
      disabled,
      kind: "checkbox",
      control: (field) =>
        Checkbox(h, {
          field,
          checked: schedule.enabled,
          onToggle: (checked) => Message.EditedSchedule({ enabled: checked }),
        }),
    });

    const timeField = (key: "start" | "end", label: string) =>
      Field(h, {
        key,
        label,
        disabled,
        kind: "popup",
        control: (field) =>
          TimeInput(h, {
            field,
            value: schedule[key],
            required: true,
            onChange: (value) => Message.EditedSchedule({ [key]: value ?? "" }),
          }),
      });

    const startField = timeField("start", "Start time");
    const endField = timeField("end", "End time");

    const invalidAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: invalid ? "Enter different start and end times." : undefined,
    });

    const saveButton = Button(h, {
      label: "Save",
      accessibleLabel: "Save schedule",
      type: "submit",
      pending: saving,
      disabled: !AsyncResult.isSuccess(result) || draft === null || invalid,
    });

    const conflictAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        issue === "conflict" || updated ? "The saved schedule changed elsewhere." : undefined,
      action: Button(h, {
        label: "Use saved",
        accessibleLabel: "Use saved schedule",
        onPress: Message.ClickedReset(),
      }),
    });

    const unconfirmedAlert = Alert(h, {
      tone: "danger",
      live: true,
      message:
        issue === "unconfirmed"
          ? "Couldn’t confirm the save. Try again when connected."
          : undefined,
    });

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: AsyncResult.isFailure(result) ? "Couldn’t load the night schedule." : undefined,
      action: Button(h, {
        label: "Try again",
        accessibleLabel: "Try again to load the night schedule",
        onPress: Message.ReceivedChange(),
      }),
    });

    const form = Stack(h, {
      element: h.form.on("submit", Message.SubmittedSchedule(), { preventDefault: true }),
      children: [
        enabledField,
        Grid(h, { minColumn: "medium", children: [startField, endField] }),
        invalidAlert,
        Row(h, { justify: "end", children: [saveButton] }),
      ],
    });

    return Card(h, {
      title: "Dim clock",
      headingLevel: 3,
      children: [
        form,
        HiddenText(h, {
          element: h.p.attr("role", "status"),
          children: [
            saving
              ? "Saving night schedule…"
              : AsyncResult.isInitial(result) && "Loading night schedule…",
          ],
        }),
        conflictAlert,
        unconfirmedAlert,
        loadAlert,
      ],
    });
  },
});

export const NightScheduleSettings = NightScheduleSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetNightSchedule.layer,
      RefreshNightSchedule.layer,
      SaveNightSchedule.layer,
    ).pipe(Layer.provideMerge(DisplayClient.layer)),
  ),
);
