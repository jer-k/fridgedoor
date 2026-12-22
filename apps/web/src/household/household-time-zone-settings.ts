import { SetupProgress } from "./setup-progress.ts";
import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { Command, Component, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { calendarTimeZones } from "../calendar/calendar-time-zones.ts";
import { HouseholdTimeZoneApi } from "../services/api.ts";
import { HouseholdTimeZoneState, RefreshHouseholdTimeZone } from "./household-time-zone-scope.ts";
import { adminWriteError } from "./admin-error.ts";
import "./household-time-zone.css";

export const HouseholdTimeZoneSettingsMessage = UiSchema.TaggedEnum({
  PickedTimeZone: { timeZone: HouseholdTimeZone.fields.timeZone },
  SubmittedTimeZone: {},
  RetriedTimeZone: {},
  ReviewedCurrentTimeZone: { version: HouseholdTimeZone.fields.version },
  DiscardedTimeZone: {},
  RequestedRetry: {},
  SavedTimeZone: {},
  RejectedTimeZone: {},
  DeniedTimeZone: { reason: Schema.String },
  UnconfirmedTimeZone: {},
});

const Message = HouseholdTimeZoneSettingsMessage;

const SaveButton = Renderer.ref<HTMLButtonElement>("SaveHouseholdTimeZone");

const focusSave = HtmlCommand.focus(SaveButton, () => Component.noop);

const Phase = Schema.Literals(["editing", "saving", "saved", "conflict", "unconfirmed"]);

export class SaveHouseholdTimeZone extends Command.Service<SaveHouseholdTimeZone>()(
  "household/SaveTimeZone",
  {
    args: HouseholdTimeZone.fields,
    success: Message,
    invalidates: () => [GetHouseholdTimeZone],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      HouseholdTimeZoneApi,
      ({ householdTimeZone }) =>
        (payload) =>
          householdTimeZone.update({ payload }).pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: () => Message.SavedTimeZone(),
              onFailure: (error) => {
                const reason = adminWriteError(error);

                if (reason !== null) return Message.DeniedTimeZone({ reason });

                return Predicate.isTagged(error, "Conflict")
                  ? Message.RejectedTimeZone()
                  : Message.UnconfirmedTimeZone();
              },
            }),
          ),
    ),
  );
}

function editState(
  { saved, failed }: typeof HouseholdTimeZoneState.Type,
  draft: typeof HouseholdTimeZone.Type | null,
  phase: typeof Phase.Type,
) {
  const fresh = saved !== null && !failed;

  const exactResult =
    draft !== null && saved?.version === draft.version + 1 && saved.timeZone === draft.timeZone;

  const confirmed = phase === "unconfirmed" && exactResult;
  const changed = draft !== null && saved !== null && saved.version !== draft.version;
  const review = !confirmed && (changed || phase === "conflict");
  const busy = phase === "saving";
  const editable = saved !== null && !busy && (phase !== "unconfirmed" || confirmed);
  const canSave = fresh && editable && !review && draft !== null && phase === "editing";

  return { fresh, confirmed, review, busy, editable, canSave };
}

const isZoneChoice = Schema.is(HouseholdTimeZone.fields.timeZone);

export const HouseholdTimeZoneSettingsNoDeps = Html.component({
  name: "HouseholdTimeZoneSettings",
  props: HouseholdTimeZoneState,
  model: Schema.Struct({
    draft: Schema.NullOr(HouseholdTimeZone),
    phase: Phase,
    denial: Schema.NullOr(Schema.String),
  }),
  reads: {
    setup: {
      owner: SetupProgress,
      optional: true,
      report: ({ draft }) => (draft === null ? null : "zone"),
    },
  },
  message: Message,
  restore: false,
}).make({
  init: () => ({ draft: null, phase: "editing", denial: null }),
  subscriptions: ({ props, model }) => [
    editState(props, model.draft, model.phase).confirmed &&
      Subscription.make("confirmed-household-time-zone", Stream.succeed(Message.SavedTimeZone())),
  ],
  update: {
    PickedTimeZone: ($, { timeZone }) => {
      const { draft, phase } = $.model;
      const { saved } = $.props;

      return saved !== null && editState($.props, draft, phase).editable
        ? $.evolve({
            draft:
              saved.timeZone === timeZone
                ? null
                : { version: draft?.version ?? saved.version, timeZone },
            phase: "editing",
            denial: null,
          })
        : $.model;
    },
    SubmittedTimeZone: ($) => {
      const { draft, phase } = $.model;

      return draft !== null && editState($.props, draft, phase).canSave
        ? $.evolve({ phase: "saving", denial: null }).run(
            focusSave,
            SaveHouseholdTimeZone.make(draft).pipe(Command.afterRefetch("6 seconds")),
          )
        : $.model;
    },
    RetriedTimeZone: ($) => {
      const { draft, phase } = $.model;
      const { fresh, confirmed, review } = editState($.props, draft, phase);

      return draft !== null && phase === "unconfirmed" && fresh && !confirmed && !review
        ? $.evolve({ phase: "saving", denial: null }).run(
            focusSave,
            SaveHouseholdTimeZone.make(draft).pipe(Command.afterRefetch("6 seconds")),
          )
        : $.model;
    },
    ReviewedCurrentTimeZone: ($, { version }) => {
      const { draft, phase } = $.model;
      const { saved } = $.props;
      const { fresh, review } = editState($.props, draft, phase);

      return draft !== null &&
        saved?.version === version &&
        saved.version !== draft.version &&
        fresh &&
        review &&
        phase !== "saving"
        ? $.evolve({
            draft: draft.timeZone === saved.timeZone ? null : { ...draft, version },
            phase: "editing",
            denial: null,
          }).run(focusSave)
        : $.model;
    },
    DiscardedTimeZone: ($) =>
      $.model.phase === "saving"
        ? $.model
        : $.evolve({ draft: null, phase: "editing", denial: null }).run(focusSave),
    RequestedRetry: ($) => $.run(RefreshHouseholdTimeZone.make().pipe(Command.asNoop)),
    SavedTimeZone: ($) => $.evolve({ phase: "saved", draft: null }),
    DeniedTimeZone: ($, { reason }) => $.evolve({ phase: "editing", denial: reason }),
    RejectedTimeZone: ($) => $.evolve({ phase: "conflict" }),
    UnconfirmedTimeZone: ($) => $.evolve({ phase: "unconfirmed" }),
  },
  view: (h, { draft, phase, denial }) => {
    const { saved, deviceTimeZone, failed, waiting } = h.props;
    const { fresh, confirmed, review, busy, editable, canSave } = editState(h.props, draft, phase);
    const value = draft === null ? saved?.timeZone : draft.timeZone;
    const heading = h.id("household-time-zone-heading");
    const description = h.id("household-time-zone-description");
    const preview = h.id("household-time-zone-choice");
    const showChoice = draft !== null && !confirmed;

    const zoneLabel = (zone: string) =>
      h.span(zone.split(/(?<=[/_])/u).flatMap((part, index) => [index > 0 && h.wbr, part]));

    const zones = Array.from(
      new Set([
        ...calendarTimeZones(deviceTimeZone),
        ...(saved?.timeZone == null ? [] : [saved.timeZone]),
        ...(value == null ? [] : [value]),
      ]),
    );

    return h.section
      .class("settings-panel household-time-zone")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.id(heading).children("Household time zone"),
        h.p
          .id(description)
          .children(
            "Choose one time zone for daily plans or use each device’s own. Dimming always follows the device clock.",
          ),
        saved !== null &&
          h.p
            .attr("role", "status")
            .children(
              saved.timeZone === null
                ? ["Current time zone on this device: ", zoneLabel(deviceTimeZone)]
                : ["Current household time zone: ", zoneLabel(saved.timeZone)],
            ),
        !failed &&
          saved === null &&
          h.p.attr("role", "status").children("Loading household time zone…"),
        failed &&
          h.div
            .class("household-time-zone-feedback")
            .children(
              h.p
                .attr("role", "status")
                .children(
                  saved === null
                    ? "Couldn’t load the household time zone."
                    : "Couldn’t refresh the household time zone. Showing the last known setting.",
                ),
              h.button
                .class("editor-button")
                .attr("type", "button")
                .disabled(waiting)
                .on("click", Message.RequestedRetry())
                .children("Retry time zone"),
            ),
        saved !== null &&
          h.form
            .class("household-time-zone-form")
            .on("submit", Message.SubmittedTimeZone())
            .children(
              h.label.class("editor-field").children(
                h.span("Time zone"),
                h.select
                  .attr("aria-describedby", showChoice ? `${description} ${preview}` : description)
                  .disabled(!editable)
                  .value(value ?? "")
                  .on("change", ({ value }) =>
                    isZoneChoice(value === "" ? null : value)
                      ? Message.PickedTimeZone({ timeZone: value === "" ? null : value })
                      : undefined,
                  )
                  .children(
                    h.option.attr("value", "").children("Use device time zone"),
                    zones.map((zone) => h.option.key(zone).attr("value", zone).children(zone)),
                  ),
              ),
              showChoice &&
                h.p
                  .id(preview)
                  .class("household-time-zone-choice")
                  .children(
                    value === null
                      ? ["Use this device’s time zone (", zoneLabel(deviceTimeZone), ")"]
                      : ["Selected: ", zoneLabel(value ?? "")],
                  ),
              denial !== null && h.p.attr("role", "alert").children(denial),
              busy && h.p.attr("role", "status").children("Saving time zone…"),
              (phase === "saved" || confirmed) &&
                h.p.attr("role", "status").children("Household time zone saved."),
              !busy &&
                review &&
                h.p
                  .attr("role", "alert")
                  .children(
                    "The household time zone changed. Review it above, then keep or discard your choice.",
                  ),
              phase === "unconfirmed" &&
                !confirmed &&
                !review &&
                h.p
                  .attr("role", "alert")
                  .children(
                    "Couldn’t confirm the save. Check the current setting or retry the same request.",
                  ),
              h.div.class("household-time-zone-actions").children(
                review &&
                  !busy &&
                  saved.version !== draft?.version &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .attr("aria-disabled", !fresh ? "true" : undefined)
                    .on("click", Message.ReviewedCurrentTimeZone({ version: saved.version }))
                    .children("Keep my choice"),
                phase === "unconfirmed" &&
                  !confirmed &&
                  !review &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .attr("aria-disabled", !fresh ? "true" : undefined)
                    .on("click", Message.RetriedTimeZone())
                    .children("Retry save"),
                draft !== null &&
                  !confirmed &&
                  !busy &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .on("click", Message.DiscardedTimeZone())
                    .children("Discard"),
                h.button
                  .key("save")
                  .ref(SaveButton)
                  .class("editor-button editor-primary")
                  .attr("type", "submit")
                  .attr("aria-disabled", !canSave ? "true" : undefined)
                  .children("Save time zone"),
              ),
            ),
      );
  },
});

export const HouseholdTimeZoneSettings = HouseholdTimeZoneSettingsNoDeps.pipe(
  Component.provide(SaveHouseholdTimeZone.layer.pipe(Layer.provide(HouseholdTimeZoneApi.layer))),
);
