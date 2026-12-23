import { ZoneReview, zoneReviewBlocked } from "#domain/zone-review";
import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import {
  GetDeparturePreparation,
  ListDeparturePreparation,
  ListPreparationChoices,
} from "#queries/departure-preparation";
import { GetRecognitionReview } from "#queries/recognition-review";
import { GetTaskRoutine, ListTaskOccurrences } from "#queries/task-board";
import { ListDepartures } from "#queries/travel";
import { Member } from "@fridgedoor/domain/members";
import {
  PreparationChange,
  PreparationChecklist,
  PreparationCompletion,
  PreparationItem,
  type PreparationChoice,
} from "@fridgedoor/domain/departure-preparation";
import { Effect, Predicate, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { Command, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button, Dialog, DialogTrigger } from "effect/ui/kit";
import { DeparturePreparationApi } from "../services/api.ts";
import { calendarDetailsId } from "./calendar-details.ts";
import "./preparation-items.css";

const partLabels = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

const statuses = { pending: "To do", done: "Done", skipped: "Skipped" };

export function preparationSlotDetails(
  { target }: typeof PreparationChoice.Type,
  members: ReadonlyArray<typeof Member.Type>,
) {
  const member = members.find(({ id }) => id === target.memberId)?.name ?? "Unknown assignee";

  return target.partOfDay === null ? member : [member, partLabels[target.partOfDay]].join(" · ");
}

const Params = Schema.Struct({
  ...GetDeparturePreparation.args.fields,
  linkId: PreparationItem.fields.linkId,
});

const { operationId, ...completionFields } = PreparationCompletion.fields;

const Selection = Schema.Struct({ params: Params, payload: Schema.Struct(completionFields) });

const Attempt = Schema.Struct({ ...Selection.fields, operationId: Schema.optional(operationId) });

const Outcome = UiSchema.TaggedEnum({
  Confirmed: {},
  Conflict: {},
  TimeZoneChanged: { timeZone: PreparationCompletion.fields.timeZone },
  Unavailable: {},
  Unconfirmed: { attempt: Schema.Struct({ ...Selection.fields, operationId }) },
});

const Unlink = {
  linkId: PreparationItem.fields.linkId,
  base: Schema.Struct({
    eventVersion: PreparationChange.fields.eventVersion,
    travelVersion: PreparationChange.fields.travelVersion,
    version: PreparationChange.fields.version,
  }),
};

const Events = UiSchema.TaggedEnum({ RequestedUnlink: Unlink, Opened: {}, Closed: {} });

export const PreparationItemsMessage = UiSchema.TaggedEnum({
  OpenedPreparation: {},
  ClosedPreparation: {},
  ClickedCompletion: { selection: Selection },
  ClickedRetryCompletion: {},
  ClickedReviewChecklist: {},
  ClickedRefreshPreparation: {},
  ClickedUnlink: Unlink,
  FinishedCompletion: { outcome: Outcome },
});

export const PreparationMissing = Schema.Literals(["loading", "failed", "departed", "unavailable"]);

export class SetPreparationCompletion extends Command.Service<SetPreparationCompletion>()(
  "calendar/SetPreparationCompletion",
  {
    args: Attempt.fields,
    success: PreparationItemsMessage,
    invalidates: ({ params: { calendarId, uid } }) => [
      GetHouseholdTimeZone,
      GetDeparturePreparation.entry({ calendarId, uid }),
      ListDeparturePreparation,
      ListPreparationChoices,
      ListTaskOccurrences,
      GetTaskRoutine,
      GetRecognitionReview,
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* DeparturePreparationApi;
      const random = yield* SecureRandom.SecureRandom;

      return Effect.fnUntraced(function* ({ params, payload, operationId }) {
        const id = operationId ?? (yield* random.uuidV4());

        const outcome = yield* api.departurePreparation
          .setCompletion({ params, payload: { ...payload, operationId: id } })
          .pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: () => Outcome.Confirmed(),
              onFailure: (error) => {
                if (Predicate.isTagged(error, "HouseholdTimeZoneMismatch"))
                  return Outcome.TimeZoneChanged({ timeZone: payload.timeZone });

                if (Predicate.isTagged(error, "Conflict")) return Outcome.Conflict();

                if (
                  Predicate.isTagged(error, "NotFound") ||
                  Predicate.isTagged(error, "InvalidCalendarRequest")
                )
                  return Outcome.Unavailable();

                return Outcome.Unconfirmed({ attempt: { params, payload, operationId: id } });
              },
            }),
          );

        return PreparationItemsMessage.FinishedCompletion({ outcome });
      });
    }).pipe(Effect.provide(SecureRandom.layerWebCrypto)),
  );
}

const sameSelection = Schema.toEquivalence(Selection);

function selectionFor(
  { departure: { calendarId, uid }, eventVersion, travelVersion }: typeof PreparationChecklist.Type,
  { linkId, target, status, slotVersion }: typeof PreparationItem.Type,
  timeZone: string,
): typeof Selection.Type | undefined {
  if (status === "skipped") return undefined;

  return {
    params: { calendarId, uid, linkId },
    payload: {
      eventVersion,
      travelVersion,
      target,
      observed: { status, slotVersion },
      status: status === "pending" ? "done" : "pending",
      timeZone,
    },
  };
}

/** A stalled refresh of the task board must not block recovery of an unconfirmed write. */
const submit = (attempt: typeof Attempt.Type) =>
  SetPreparationCompletion.make(attempt).pipe(Command.afterRefetch("6 seconds"));

const RefreshPreparation = Command.make("today/RefreshPreparation", {}, () =>
  Effect.all(
    [
      GetDeparturePreparation.invalidate(),
      ListDeparturePreparation.invalidate(),
      ListDepartures.invalidate(),
      GetHouseholdTimeZone.invalidate(),
    ],
    { discard: true },
  ),
);

const missingText = {
  loading: "Loading preparation…",
  failed: "Couldn’t refresh preparation.",
  departed: "The leave-by time has passed.",
  unavailable: "This checklist is no longer available on Today.",
};

function preparationLabel({ progress }: typeof PreparationChecklist.Type) {
  const total = progress.pending + progress.done + progress.skipped;
  const skipped = progress.skipped === 0 ? "" : ` · ${progress.skipped} skipped`;

  return `Prep: ${progress.done}/${total} done${skipped}`;
}

export const PreparationItemsNoDeps = Html.component({
  name: "PreparationItems",
  props: Schema.Struct({
    zoneReview: Schema.optional(ZoneReview),
    /** A failed refresh keeps the original operation mounted without exposing stale rows. */
    checklist: Schema.NullOr(PreparationChecklist),
    members: Schema.Array(Member),
    timeZone: PreparationCompletion.fields.timeZone,
    canComplete: Schema.Boolean,
    readOnly: Schema.optionalKey(Schema.Boolean),
    waiting: Schema.Boolean,
    missing: Schema.optional(PreparationMissing),
    taskBoardHref: Schema.optional(Schema.String),
    unlink: Schema.optional(
      Schema.Struct({ version: PreparationChange.fields.version, enabled: Schema.Boolean }),
    ),
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    saving: Schema.Boolean,
    outcome: Outcome,
    attemptVersion: Schema.optional(Schema.Natural),
  }),
  message: PreparationItemsMessage,
  events: Events,
  restore: false,
}).make({
  init: () => ({ open: false, saving: false, outcome: Outcome.Confirmed() }),
  update: {
    OpenedPreparation: ($) => $.evolve({ open: true }).emit(Events.Opened()),
    ClosedPreparation: ($) =>
      $.model.saving ? $.model : $.evolve({ open: false }).emit(Events.Closed()),
    ClickedCompletion: ($, { selection }) => {
      const { checklist, timeZone, canComplete, waiting, readOnly } = $.props;
      const { saving, outcome } = $.model;

      if (
        checklist === null ||
        !canComplete ||
        readOnly ||
        waiting ||
        saving ||
        Outcome.guards.Unconfirmed(outcome) ||
        (Outcome.guards.TimeZoneChanged(outcome) &&
          zoneReviewBlocked(
            { timeZone: outcome.timeZone, version: $.model.attemptVersion },
            $.props,
          ))
      )
        return $.model;

      const item = checklist.items.find(({ linkId }) => linkId === selection.params.linkId);
      const current = item && selectionFor(checklist, item, timeZone);

      if (current === undefined || !sameSelection(current, selection)) return $.model;

      return $.evolve({
        saving: true,
        outcome: Outcome.Confirmed(),
        attemptVersion: $.props.zoneReview?.version,
      }).run(submit(selection));
    },
    ClickedRetryCompletion: ($) => {
      const { saving, outcome } = $.model;

      if (saving || !Outcome.guards.Unconfirmed(outcome)) return $.model;

      return $.evolve({ saving: true }).run(submit(outcome.attempt));
    },
    ClickedRefreshPreparation: ($) =>
      $.model.saving || $.props.waiting
        ? $.model
        : $.run(RefreshPreparation.make().pipe(Command.asNoop)),
    ClickedReviewChecklist: ($) =>
      $.model.saving ||
      $.props.checklist === null ||
      $.props.readOnly ||
      $.props.waiting ||
      !Outcome.guards.Unconfirmed($.model.outcome)
        ? $.model
        : $.evolve({ outcome: Outcome.Confirmed() }),
    FinishedCompletion: ($, { outcome }) =>
      $.model.saving ? $.evolve({ saving: false, outcome }) : $.model,
    ClickedUnlink: ($, { linkId, base }) => {
      if (
        $.props.checklist === null ||
        !$.props.unlink?.enabled ||
        $.model.saving ||
        Outcome.guards.Unconfirmed($.model.outcome)
      )
        return $.model;

      return $.emit(Events.RequestedUnlink({ linkId, base }));
    },
  },
  view: (h, { open, saving, outcome, attemptVersion }) => {
    const {
      checklist,
      timeZone,
      members,
      canComplete,
      waiting,
      readOnly,
      unlink,
      taskBoardHref,
      missing,
    } = h.props;

    const uncertain = Outcome.guards.Unconfirmed(outcome);

    const timeZoneBlocked =
      Outcome.guards.TimeZoneChanged(outcome) &&
      zoneReviewBlocked({ timeZone: outcome.timeZone, version: attemptVersion }, h.props);

    const action = (
      label: string,
      onPress: typeof PreparationItemsMessage.Type,
      disabled = false,
    ) =>
      Button(h, {
        element: h.button.class("calendar-action"),
        props: { disabled, focusableWhenDisabled: true },
        onPress,
      }).children(label);

    const rows = () => {
      if (checklist === null)
        return (
          taskBoardHref !== undefined &&
          h.div.children(
            h.p.attr("role", "status").children(missingText[missing ?? "unavailable"]),
            missing === "failed" &&
              action(
                "Reload checklist",
                PreparationItemsMessage.ClickedRefreshPreparation(),
                saving || waiting,
              ),
          )
        );

      if (checklist.items.length === 0) return h.p("No preparation chores linked.");

      const { eventVersion, travelVersion } = checklist;

      return h.ul
        .class("preparation-items")
        .attr("aria-busy", waiting ? "true" : "false")
        .children(
          checklist.items.map((item) => {
            const details = preparationSlotDetails(item, members);
            const selection = selectionFor(checklist, item, timeZone);
            const label = item.status === "done" ? "Undo" : "Check off";

            return h.li.key(item.linkId).children(
              h.div.children(h.bdi(item.title), h.small(details, " · ", statuses[item.status])),
              ((selection !== undefined && canComplete) || unlink !== undefined) &&
                h.div.class("preparation-item-actions").children(
                  selection !== undefined &&
                    canComplete &&
                    action(
                      label,
                      PreparationItemsMessage.ClickedCompletion({ selection }),
                      saving || waiting || readOnly || uncertain || timeZoneBlocked,
                    ).attr("aria-label", `${label} ${item.title} · ${details}`),
                  unlink !== undefined &&
                    action(
                      "Unlink",
                      PreparationItemsMessage.ClickedUnlink({
                        linkId: item.linkId,
                        base: { eventVersion, travelVersion, version: unlink.version },
                      }),
                      !unlink.enabled || saving || uncertain,
                    ).attr("aria-label", `Unlink ${item.title} · ${details}`),
                ),
            );
          }),
        );
    };

    const list = () =>
      h.div
        .class("preparation-checklist")
        .attr("data-prevent-idle", saving ? "" : undefined)
        .children(
          rows(),
          saving && h.p.attr("role", "status").children("Saving chore status…"),
          Outcome.guards.Conflict(outcome) &&
            h.p
              .attr("role", "alert")
              .children("Preparation changed. Check the latest status before choosing again."),
          Outcome.guards.TimeZoneChanged(outcome) &&
            h.div(
              h.p
                .attr("role", "alert")
                .children(
                  "The household time zone changed. Review the refreshed checklist before trying again.",
                ),
              timeZoneBlocked &&
                missing !== "departed" &&
                action(
                  "Refresh time zone",
                  PreparationItemsMessage.ClickedRefreshPreparation(),
                  waiting || saving,
                ),
            ),
          Outcome.guards.Unavailable(outcome) &&
            h.p
              .attr("role", "alert")
              .children("This change is no longer available for the departure."),
          uncertain &&
            !saving &&
            h.div
              .class("preparation-retry")
              .children(
                h.p
                  .attr("role", "alert")
                  .children("The chore status change couldn’t be confirmed."),
                h.div
                  .class("preparation-item-actions")
                  .children(
                    action(
                      "Retry completion change",
                      PreparationItemsMessage.ClickedRetryCompletion(),
                    ),
                    action(
                      "Review current checklist",
                      PreparationItemsMessage.ClickedReviewChecklist(),
                      waiting || readOnly || checklist === null,
                    ),
                  ),
              ),
        );

    if (taskBoardHref === undefined) return list();

    const triggerId = h.id("today-preparation-trigger");

    return h.div
      .class("today-preparation")
      .attr("data-prevent-idle", saving ? "" : undefined)
      .children(
        DialogTrigger(h, {
          element: h.button.id(triggerId).class("today-action today-preparation-trigger"),
          props: { popupId: calendarDetailsId(h), open },
          onPress: PreparationItemsMessage.OpenedPreparation(),
        }).children(checklist === null ? "Prep unavailable" : preparationLabel(checklist)),
        Dialog(h, {
          props: { id: calendarDetailsId(h), open, triggerId },
          onEmit: {
            RequestedOpen: () => undefined,
            RequestedClose: () => PreparationItemsMessage.ClosedPreparation(),
            Settled: () => undefined,
          },
          view: (dialog) =>
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("calendar-backdrop")),
              dialog.viewport(h.div.class("calendar-viewport")).children(
                dialog.popup(h.div.class("calendar-details")).children(
                  dialog.title(h.h2).children("Departure preparation"),
                  h.div
                    .class("today-preparation-details")
                    .children(
                      checklist !== null &&
                        h.p.children(h.bdi(checklist.departure.title || "Untitled event")),
                      list(),
                      h.a.class("today-action").attr("href", taskBoardHref).children("Open Tasks"),
                    ),
                  dialog
                    .initialFocus(dialog.close(h.button.class("calendar-action")))
                    .attr("aria-disabled", saving ? "true" : undefined)
                    .children("Close"),
                ),
              ),
            ) ?? View.text(""),
        }),
      );
  },
});
