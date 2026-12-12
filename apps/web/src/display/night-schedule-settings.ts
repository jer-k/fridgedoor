import { GetNightSchedule } from "#queries/get-night-schedule";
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
import { Switch } from "effect/ui/kit";
import { DisplayClient } from "./display-preferences.ts";
import { wallIdleMinutes } from "./wall-idle-preference.ts";
import "./display-settings.css";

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
    const heading = h.id("heading");
    const description = h.id("description");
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

    return h.section
      .class("settings-panel display-settings")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.attr("id", heading).children("Dim clock"),
        h.p
          .attr("id", description)
          .children(
            `Show a dim clock during these hours after ${wallIdleMinutes} minutes of inactivity in wall mode. Times follow this display’s local time zone.`,
          ),
        h.form
          .class("night-schedule-form")
          .on("submit", Message.SubmittedSchedule(), { preventDefault: true })
          .children(
            Switch(h, {
              props: { checked: schedule.enabled, disabled },
              onToggle: ({ checked }) => Message.EditedSchedule({ enabled: checked }),
              view: (parts) =>
                parts
                  .root(h.button.class("display-settings-switch"))
                  .attr("aria-describedby", description)
                  .children("Enable dim clock", parts.thumb(h.span)),
            }),
            h.div.class("night-schedule-hours").children(
              h.label.class("display-settings-field").children(
                "Start time",
                h.input
                  .attrs({ type: "time", required: "" })
                  .value(schedule.start)
                  .disabled(disabled)
                  .on("input", ({ value }) => Message.EditedSchedule({ start: value })),
              ),
              h.label.class("display-settings-field").children(
                "End time",
                h.input
                  .attrs({ type: "time", required: "" })
                  .value(schedule.end)
                  .disabled(disabled)
                  .on("input", ({ value }) => Message.EditedSchedule({ end: value })),
              ),
            ),
            invalid &&
              h.p
                .attr("role", "alert")
                .children(
                  schedule.start === "" || schedule.end === ""
                    ? "Enter both a start time and an end time."
                    : "Enter different start and end times.",
                ),
            h.button
              .class("display-settings-switch")
              .attr("type", "submit")
              .disabled(disabled || draft === null || invalid)
              .children("Save schedule"),
          ),
        saving && h.p.attr("role", "status").children("Saving night schedule…"),
        (issue === "conflict" || updated) &&
          h.div.children(
            h.p.attr("role", "alert").children("The saved schedule changed elsewhere."),
            h.button
              .class("display-settings-switch")
              .disabled(saving)
              .on("click", Message.ClickedReset())
              .children("Use saved schedule"),
          ),
        issue === "unconfirmed" &&
          h.p
            .attr("role", "alert")
            .children("Couldn’t confirm the save. Try again when connected."),
        AsyncResult.match(result, {
          onInitial: () => h.p("Loading night schedule…"),
          onSuccess: () => null,
          onFailure: () =>
            h.div.children(
              h.p.attr("role", "alert").children("Couldn’t load the night schedule."),
              h.button
                .class("display-settings-switch")
                .on("click", Message.ReceivedChange())
                .children("Retry loading schedule"),
            ),
        }),
      );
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
