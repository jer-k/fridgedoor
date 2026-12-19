import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Layer, Predicate, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { calendarTimeZones } from "../calendar/calendar-time-zones.ts";
import { HouseholdTimeZoneApi } from "../services/api.ts";
import { HouseholdTimeZoneState, RefreshHouseholdTimeZone } from "./household-time-zone-scope.ts";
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
  UnconfirmedTimeZone: {},
});

const Message = HouseholdTimeZoneSettingsMessage;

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
              onFailure: (error) =>
                Predicate.isTagged(error, "Conflict")
                  ? Message.RejectedTimeZone()
                  : Message.UnconfirmedTimeZone(),
            }),
          ),
    ),
  );
}

function editState(
  { saved, failed, waiting }: typeof HouseholdTimeZoneState.Type,
  draft: typeof HouseholdTimeZone.Type | null,
  phase: typeof Phase.Type,
) {
  const fresh = saved !== null && !failed && !waiting;

  const exactResult =
    draft !== null && saved?.version === draft.version + 1 && saved.timeZone === draft.timeZone;

  const confirmed = phase === "unconfirmed" && exactResult;
  const changed = draft !== null && saved !== null && saved.version !== draft.version;
  const review = !confirmed && (changed || phase === "conflict");
  const busy = phase === "saving";
  const editable = fresh && !busy && !review && (phase !== "unconfirmed" || confirmed);

  return { fresh, confirmed, review, busy, editable };
}

const isZoneChoice = Schema.is(HouseholdTimeZone.fields.timeZone);

export const HouseholdTimeZoneSettingsNoDeps = Html.component({
  name: "HouseholdTimeZoneSettings",
  props: HouseholdTimeZoneState,
  model: Schema.Struct({ draft: Schema.NullOr(HouseholdTimeZone), phase: Phase }),
  message: Message,
  restore: false,
}).make({
  init: () => ({ draft: null, phase: "editing" }),
  update: {
    PickedTimeZone: ($, { timeZone }) => {
      const { draft, phase } = $.model;
      const { saved } = $.props;

      return saved !== null && editState($.props, draft, phase).editable
        ? $.evolve({
            draft: saved.timeZone === timeZone ? null : { version: saved.version, timeZone },
            phase: "editing",
          })
        : $.model;
    },
    SubmittedTimeZone: ($) => {
      const { draft, phase } = $.model;

      return draft !== null && phase === "editing" && editState($.props, draft, phase).editable
        ? $.evolve({ phase: "saving" }).run(
            SaveHouseholdTimeZone.make(draft).pipe(Command.afterRefetch("6 seconds")),
          )
        : $.model;
    },
    RetriedTimeZone: ($) => {
      const { draft, phase } = $.model;
      const { fresh, confirmed, review } = editState($.props, draft, phase);

      return draft !== null && phase === "unconfirmed" && fresh && !confirmed && !review
        ? $.evolve({ phase: "saving" }).run(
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
          })
        : $.model;
    },
    DiscardedTimeZone: ($) =>
      $.model.phase === "saving" ? $.model : $.evolve({ draft: null, phase: "editing" }),
    RequestedRetry: ($) => $.run(RefreshHouseholdTimeZone.make().pipe(Command.asNoop)),
    SavedTimeZone: ($) => $.evolve({ phase: "saved", draft: null }),
    RejectedTimeZone: ($) => $.evolve({ phase: "conflict" }),
    UnconfirmedTimeZone: ($) => $.evolve({ phase: "unconfirmed" }),
  },
  view: (h, { draft, phase }) => {
    const { saved, deviceTimeZone, failed, waiting } = h.props;
    const { fresh, confirmed, review, busy, editable } = editState(h.props, draft, phase);
    const value = draft === null ? saved?.timeZone : draft.timeZone;
    const heading = h.id("household-time-zone-heading");
    const description = h.id("household-time-zone-description");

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
            "Use one time zone for the household’s calendar and daily plans, or let each device use its own. Display dimming follows this device’s clock.",
          ),
        saved !== null &&
          h.p
            .attr("role", "status")
            .children(
              saved.timeZone === null
                ? `Current time zone on this device: ${deviceTimeZone} (device time zone)`
                : `Current household time zone: ${saved.timeZone}`,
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
                  .attr("aria-describedby", description)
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
              busy && h.p.attr("role", "status").children("Saving time zone…"),
              (phase === "saved" || confirmed) &&
                h.p.attr("role", "status").children("Household time zone saved."),
              !busy &&
                review &&
                h.p
                  .attr("role", "alert")
                  .children(
                    "The household time zone changed. Review the current setting above before saving your choice.",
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
                    .disabled(!fresh)
                    .on("click", Message.ReviewedCurrentTimeZone({ version: saved.version }))
                    .children("Use current version"),
                phase === "unconfirmed" &&
                  !confirmed &&
                  !review &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .disabled(!fresh)
                    .on("click", Message.RetriedTimeZone())
                    .children("Retry save"),
                draft !== null &&
                  !confirmed &&
                  !busy &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .on("click", Message.DiscardedTimeZone())
                    .children("Discard change"),
                h.button
                  .class("editor-button editor-primary")
                  .attr("type", "submit")
                  .disabled(!editable || draft === null || phase !== "editing")
                  .children("Save time zone"),
              ),
            ),
      );
  },
});

export const HouseholdTimeZoneSettings = HouseholdTimeZoneSettingsNoDeps.pipe(
  Component.provide(SaveHouseholdTimeZone.layer.pipe(Layer.provide(HouseholdTimeZoneApi.layer))),
);
