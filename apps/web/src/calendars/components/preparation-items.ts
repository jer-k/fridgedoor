import { ZoneReview, zoneReviewBlocked } from "#domain/household/zone-review";
import { GetHouseholdTimeZone } from "#household/queries/get-household-time-zone";
import { GetDeparturePreparation } from "../queries/get-departure-preparation.ts";
import { ListDeparturePreparation } from "../queries/list-departure-preparation.ts";
import { ListPreparationChoices } from "../queries/list-preparation-choices.ts";
import { GetRecognitionReview } from "#tasks/queries/get-recognition-review";
import { GetTaskRoutine } from "#tasks/queries/get-task-routine";
import { ListTaskOccurrences } from "#tasks/queries/list-task-occurrences";
import { ListDepartures } from "../queries/list-departures.ts";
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
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DeparturePreparationApi } from "#api/services/api";
import { Button } from "#components/ui/button";
import { CheckRow } from "#components/ui/check-row";
import { Dialog } from "#components/ui/dialog";
import { HiddenText } from "#components/ui/hidden-text";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { ListRow } from "#components/ui/list-row";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";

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
            Effect.timeout("3 seconds"),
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
  SetPreparationCompletion.make(attempt).pipe(Command.afterRefetch("2 seconds"));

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
    savingLinkId: Schema.NullOr(PreparationItem.fields.linkId),
    outcome: Outcome,
    attemptVersion: Schema.optional(Schema.Natural),
  }),
  message: PreparationItemsMessage,
  events: Events,
  restore: false,
}).make({
  init: () => ({ open: false, savingLinkId: null, outcome: Outcome.Confirmed() }),
  update: {
    OpenedPreparation: ($) => $.evolve({ open: true }).emit(Events.Opened()),
    ClosedPreparation: ($) =>
      $.model.savingLinkId !== null ? $.model : $.evolve({ open: false }).emit(Events.Closed()),
    ClickedCompletion: ($, { selection }) => {
      const { checklist, timeZone, canComplete, waiting, readOnly } = $.props;
      const { savingLinkId, outcome } = $.model;

      if (
        checklist === null ||
        !canComplete ||
        readOnly ||
        waiting ||
        savingLinkId !== null ||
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
        savingLinkId: selection.params.linkId,
        outcome: Outcome.Confirmed(),
        attemptVersion: $.props.zoneReview?.version,
      }).run(submit(selection));
    },
    ClickedRetryCompletion: ($) => {
      const { savingLinkId, outcome } = $.model;

      if (savingLinkId !== null || !Outcome.guards.Unconfirmed(outcome)) return $.model;

      return $.evolve({ savingLinkId: outcome.attempt.params.linkId }).run(submit(outcome.attempt));
    },
    ClickedRefreshPreparation: ($) =>
      $.model.savingLinkId !== null || $.props.waiting
        ? $.model
        : $.run(RefreshPreparation.make().pipe(Command.asNoop)),
    ClickedReviewChecklist: ($) =>
      $.model.savingLinkId !== null ||
      $.props.checklist === null ||
      $.props.readOnly ||
      $.props.waiting ||
      !Outcome.guards.Unconfirmed($.model.outcome)
        ? $.model
        : $.evolve({ outcome: Outcome.Confirmed() }),
    FinishedCompletion: ($, { outcome }) =>
      $.model.savingLinkId !== null ? $.evolve({ savingLinkId: null, outcome }) : $.model,
    ClickedUnlink: ($, { linkId, base }) => {
      if (
        $.props.checklist === null ||
        !$.props.unlink?.enabled ||
        $.model.savingLinkId !== null ||
        Outcome.guards.Unconfirmed($.model.outcome)
      )
        return $.model;

      return $.emit(Events.RequestedUnlink({ linkId, base }));
    },
  },
  view: (h, { open, savingLinkId, outcome, attemptVersion }) => {
    const saving = savingLinkId !== null;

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

    const refresh = (label: string) =>
      Button(h, {
        iconOnly: true,
        label,
        icon: refreshCw,
        disabled: saving || waiting,
        keepFocusWhenDisabled: true,
        onPress: PreparationItemsMessage.ClickedRefreshPreparation(),
      });

    const rows = () => {
      if (checklist === null)
        return (
          taskBoardHref !== undefined &&
          Row(h, {
            grow: "first",
            children: [
              Text(h, {
                element: h.p.attr("role", "status"),
                children: [missingText[missing ?? "unavailable"]],
              }),
              missing === "failed" && refresh("Reload checklist"),
            ],
          })
        );

      if (checklist.items.length === 0)
        return Text(h, { children: ["No preparation chores linked."] });

      const { eventVersion, travelVersion } = checklist;

      return Stack(h, {
        element: h.ul.attr("aria-busy", waiting ? "true" : "false"),
        gap: "xsmall",
        children: checklist.items.map((item) => {
          const details = preparationSlotDetails(item, members);
          const selection = selectionFor(checklist, item, timeZone);

          const trailing =
            unlink === undefined
              ? undefined
              : Button(h, {
                  label: "Unlink",
                  accessibleLabel: `Unlink ${item.title} · ${details}`,
                  disabled: !unlink.enabled || saving || uncertain,
                  onPress: PreparationItemsMessage.ClickedUnlink({
                    linkId: item.linkId,
                    base: { eventVersion, travelVersion, version: unlink.version },
                  }),
                });

          const row = { key: item.linkId, title: item.title, trailing };

          if (!canComplete)
            return ListRow(h, { ...row, detail: `${details} · ${statuses[item.status]}` });

          return CheckRow(h, {
            ...row,
            detail: details,
            state: item.status === "skipped" ? statuses.skipped : undefined,
            checked: item.status === "done",
            loading: savingLinkId === item.linkId,
            disabled:
              selection === undefined ||
              saving ||
              waiting ||
              readOnly ||
              uncertain ||
              timeZoneBlocked,
            onToggle: () =>
              selection === undefined
                ? undefined
                : PreparationItemsMessage.ClickedCompletion({ selection }),
          });
        }),
      });
    };

    const idle = saving ? "" : undefined;

    const alert = (message: string) =>
      Text(h, { element: h.p.attr("role", "alert"), tone: "warning", children: [message] });

    const list = Stack(h, {
      element: h.div.attr("data-prevent-idle", idle),
      children: [
        rows(),
        HiddenText(h, {
          element: h.p.attr("role", "status"),
          children: [saving ? "Saving chore status…" : ""],
        }),
        Outcome.guards.Conflict(outcome) &&
          alert("Preparation changed. Check the latest status before choosing again."),
        Outcome.guards.TimeZoneChanged(outcome) &&
          Row(h, {
            grow: "first",
            children: [
              alert(
                "The household time zone changed. Review the refreshed checklist before trying again.",
              ),
              timeZoneBlocked && missing !== "departed" && refresh("Refresh time zone"),
            ],
          }),
        Outcome.guards.Unavailable(outcome) &&
          alert("This change is no longer available for the departure."),
        uncertain && !saving && alert("The chore status change couldn’t be confirmed."),
        uncertain &&
          !saving &&
          Row(h, {
            justify: "end",
            children: [
              Button(h, {
                label: "Review",
                accessibleLabel: "Review current checklist",
                onPress: PreparationItemsMessage.ClickedReviewChecklist(),
                disabled: waiting || readOnly || checklist === null,
              }),
              Button(h, {
                iconOnly: true,
                label: "Retry completion change",
                icon: refreshCw,
                onPress: PreparationItemsMessage.ClickedRetryCompletion(),
              }),
            ],
          }),
      ],
    });

    if (taskBoardHref === undefined) return list;

    return h.div.attr("data-prevent-idle", idle).children(
      Dialog(h, {
        open,
        title: "Departure preparation",
        focusTitle: true,
        onOpen: PreparationItemsMessage.OpenedPreparation(),
        onClose: PreparationItemsMessage.ClosedPreparation(),
        trigger: (part) =>
          Button(h, {
            part,
            label: checklist === null ? "Prep unavailable" : preparationLabel(checklist),
          }),
        children: [
          checklist !== null &&
            Text(h, {
              strong: true,
              children: [h.bdi(checklist.departure.title || "Untitled event")],
            }),
          list,
        ],
        actions: (close) => [
          Button(h, { label: "Close", part: close, disabled: saving }),
          Button(h, { label: "Open Tasks", href: taskBoardHref, variant: "primary" }),
        ],
      }),
    );
  },
});
