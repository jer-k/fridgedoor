import { DepartureEvents, type DepartureChange } from "./departure-drafts.ts";
import { readWaiting } from "#api/queries/retry-failed-read";
import { ZoneReview } from "#domain/household/zone-review";
import { GetHouseholdTimeZone } from "#household/queries/get-household-time-zone";
import { PreparationItemsNoDeps, preparationSlotDetails } from "./preparation-items.ts";
import { GetDeparturePreparation } from "../queries/get-departure-preparation.ts";
import { ListDeparturePreparation } from "../queries/list-departure-preparation.ts";
import { ListPreparationChoices } from "../queries/list-preparation-choices.ts";
import { TimeZone, type Occurrence } from "@fridgedoor/calendar/model";
import { Id } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import {
  PreparationChange,
  PreparationChanged,
  PreparationChoice,
  PreparationLink,
  PreparationUnlink,
  type PreparationUnavailable,
} from "@fridgedoor/domain/departure-preparation";
import { Effect, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Field } from "#components/ui/field";
import { Heading } from "#components/ui/heading";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Row } from "#components/ui/row";
import { Select } from "#components/ui/select";
import { Separator } from "#components/ui/separator";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { DeparturePreparationApi } from "#api/services/api";
import "./event-preparation-editor.css";

const { eventVersion, travelVersion, version } = PreparationChange.fields;

const Revisions = Schema.Struct({ eventVersion, travelVersion, version });

const changed = (state: DepartureChange["state"]) =>
  DepartureEvents.ChangedDeparture({ editor: "preparation", state });

const Draft = Schema.Struct({ choice: PreparationChoice, base: Revisions, timeZone: TimeZone });

const Issue = Schema.Literals(["conflict", "time-zone-changed", "unavailable", "unconfirmed"]);

const Message = UiSchema.TaggedEnum({
  ChangedSlot: { key: Schema.String },
  SubmittedLink: {},
  ClickedUnlink: { linkId: Id, base: Revisions },
  ClickedRetryLoad: {},
  FinishedRetryRead: {},
  ClickedRetryChange: {},
  ClickedReviewLatest: {},
  SucceededChange: { version: PreparationChanged.fields.version },
  FailedChange: { issue: Issue },
});

export { Message as EventPreparationEditorMessage };

export class RefreshEventPreparation extends Command.Service<RefreshEventPreparation>()(
  "calendar/RefreshEventPreparation",
  {
    args: { params: GetDeparturePreparation.args, timeZone: TimeZone },
    invalidates: ({ params, timeZone }) => [
      GetDeparturePreparation.entry(params),
      ListPreparationChoices.entry({ params, query: { timeZone } }),
    ],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class ChangeEventPreparation extends Command.Service<ChangeEventPreparation>()(
  "calendar/ChangeEventPreparation",
  {
    args: { params: GetDeparturePreparation.args, payload: PreparationChange },
    success: Message,
    invalidates: () => [
      GetHouseholdTimeZone,
      GetDeparturePreparation,
      ListPreparationChoices,
      ListDeparturePreparation,
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      DeparturePreparationApi,
      (api) => (request) =>
        api.departurePreparation.change(request).pipe(
          Effect.timeout("3 seconds"),
          Effect.match({
            onSuccess: ({ version }) => Message.SucceededChange({ version }),
            onFailure: (error) => {
              if (Predicate.isTagged(error, "HouseholdTimeZoneMismatch"))
                return Message.FailedChange({ issue: "time-zone-changed" });

              if (Predicate.isTagged(error, "Conflict"))
                return Message.FailedChange({ issue: "conflict" });

              if (
                Predicate.isTagged(error, "NotFound") ||
                Predicate.isTagged(error, "InvalidPreparationRequest") ||
                Predicate.isTagged(error, "InvalidCalendarRequest")
              )
                return Message.FailedChange({ issue: "unavailable" });

              return Message.FailedChange({ issue: "unconfirmed" });
            },
          }),
        ),
    ),
  );
}

const revisions = ({ eventVersion, travelVersion, version }: typeof Revisions.Type) => ({
  eventVersion,
  travelVersion,
  version,
});

const sameRevisions = (a: typeof Revisions.Type, b: typeof Revisions.Type) =>
  a.eventVersion === b.eventVersion &&
  a.travelVersion === b.travelVersion &&
  a.version === b.version;

const choiceKey = ({ target }: typeof PreparationChoice.Type) =>
  JSON.stringify([
    target.taskId,
    target.occurrenceKey,
    target.partOfDay,
    target.memberId,
    target.taskVersion,
    target.memberVersion,
  ]);

const available = <A extends { readonly _tag: "Available" }, E>(
  result: AsyncResult.AsyncResult<A | typeof PreparationUnavailable.Type, E>,
) =>
  AsyncResult.isSuccess(result) && Predicate.isTagged(result.value, "Available")
    ? result.value
    : null;

const unavailableLabels = {
  cancelled: "This event was cancelled.",
  recurring: "Preparation is available for one-time events.",
  allDay: "Preparation needs an event with a start time.",
  floatingTime: "Preparation needs an event with a time zone.",
  ambiguousTime: "This event needs an unambiguous start time.",
  noTravel: "Save a travel time to add preparation chores.",
};

const submit = (
  params: typeof GetDeparturePreparation.args.Type,
  payload: typeof PreparationChange.Type,
) => ChangeEventPreparation.make({ params, payload }).pipe(Command.afterRefetch("2 seconds"));

export const EventPreparationEditorNoDeps = Html.component({
  name: "EventPreparationEditor",
  props: Schema.Struct({
    params: GetDeparturePreparation.args,
    timeZone: TimeZone,
    members: Schema.Array(Member),
    suspended: Schema.optional(Schema.Boolean),
    zoneReview: Schema.optional(ZoneReview),
  }),
  model: Schema.Struct({
    draft: Schema.NullOr(Draft),
    submitted: Schema.NullOr(PreparationChange),
    issue: Schema.NullOr(Issue),
    saving: Schema.Boolean,
    retrying: Schema.Boolean,
  }),
  message: Message,
  events: DepartureEvents,
  restore: false,
  queries: {
    preparation: { query: GetDeparturePreparation, args: ({ props }) => props.params },
    choices: {
      query: ListPreparationChoices,
      args: ({ props: { params, timeZone }, queries }) => {
        const preparation = AsyncResult.getOrElse(queries.preparation, () => null);

        return preparation?._tag === "Available" && preparation.canLink
          ? { params, query: { timeZone } }
          : undefined;
      },
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({ draft: null, submitted: null, issue: null, saving: false, retrying: false }),
  update: {
    ChangedSlot: ($, { key }) => {
      if ($.props.suspended || $.model.saving || $.model.issue !== null) return $.model;

      const { preparation, choices: result } = $.queries;
      const current = available(preparation);
      const choices = available(result);

      if (
        preparation.waiting ||
        result.waiting ||
        !current?.canLink ||
        !choices?.canLink ||
        !sameRevisions(current, choices)
      )
        return $.model;

      const choice = choices.choices.find((item) => choiceKey(item) === key);

      if (key !== "" && choice === undefined) return $.model;

      return $.evolve({
        draft:
          choice === undefined
            ? null
            : { choice, base: revisions(choices), timeZone: $.props.timeZone },
      }).emit(changed(choice === undefined ? "clean" : "changed"));
    },
    SubmittedLink: ($) => {
      const { draft, saving, issue } = $.model;
      const { preparation, choices } = $.queries;
      const current = available(preparation);
      const eligible = available(choices);

      if (
        $.props.suspended ||
        draft === null ||
        saving ||
        issue !== null ||
        draft.timeZone !== $.props.timeZone ||
        preparation.waiting ||
        choices.waiting ||
        !current?.canLink ||
        !eligible?.canLink ||
        !sameRevisions(draft.base, current) ||
        !sameRevisions(draft.base, eligible) ||
        !eligible.choices.some((item) => choiceKey(item) === choiceKey(draft.choice))
      )
        return $.model;

      const payload = {
        ...draft.base,
        change: PreparationLink.make({ target: draft.choice.target, timeZone: $.props.timeZone }),
      };

      return $.evolve({ submitted: payload, saving: true })
        .emit(changed("saving"))
        .run(submit($.props.params, payload));
    },
    ClickedUnlink: ($, { linkId, base }) => {
      const current = available($.queries.preparation);

      if (
        $.props.suspended ||
        $.model.saving ||
        $.model.issue !== null ||
        $.queries.preparation.waiting ||
        !current?.items.some((item) => item.linkId === linkId) ||
        !sameRevisions(current, base)
      )
        return $.model;

      const payload = { ...base, change: PreparationUnlink.make({ linkId }) };

      return $.evolve({ submitted: payload, saving: true })
        .emit(changed("saving"))
        .run(submit($.props.params, payload));
    },
    ClickedRetryLoad: ($) =>
      $.model.retrying
        ? $.model
        : $.evolve({ retrying: true }).run(
            RefreshEventPreparation.make({
              params: $.props.params,
              timeZone: $.props.timeZone,
            }).pipe(Command.as(Message.FinishedRetryRead()), Command.afterRefetch("4 seconds")),
          ),
    FinishedRetryRead: ($) => $.evolve({ retrying: false }),
    ClickedRetryChange: ($) => {
      const { saving, submitted, issue } = $.model;

      return $.props.suspended ||
        saving ||
        submitted === null ||
        issue !== "unconfirmed" ||
        linkUsesOtherZone(submitted, $.props.timeZone)
        ? $.model
        : $.evolve({ saving: true, issue: null })
            .emit(changed("saving"))
            .run(submit($.props.params, submitted));
    },
    ClickedReviewLatest: ($) => {
      const { draft, saving } = $.model;
      const { preparation, choices } = $.queries;
      const current = available(preparation);
      const eligible = available(choices);

      if (
        $.props.suspended ||
        saving ||
        !AsyncResult.isSuccess(preparation) ||
        preparation.waiting ||
        choices.waiting
      )
        return $.model;

      if (draft !== null && current?.canLink && (!eligible || !sameRevisions(current, eligible)))
        return $.model;

      const canKeep =
        draft !== null &&
        current?.canLink &&
        eligible?.canLink &&
        sameRevisions(current, eligible) &&
        eligible.choices.some((item) => choiceKey(item) === choiceKey(draft.choice));

      return $.evolve({
        draft: canKeep ? { ...draft, base: revisions(eligible), timeZone: $.props.timeZone } : null,
        submitted: null,
        issue: null,
      }).emit(changed(canKeep ? "changed" : "clean"));
    },
    SucceededChange: ($, { version }) => {
      const { draft, submitted } = $.model;

      if (submitted === null) return $.model;

      const remainingDraft = Predicate.isTagged(submitted.change, "Unlink") ? draft : null;

      return $.evolve({
        draft:
          remainingDraft !== null && sameRevisions(remainingDraft.base, submitted)
            ? { ...remainingDraft, base: { ...remainingDraft.base, version } }
            : remainingDraft,
        submitted: null,
        issue: null,
        saving: false,
      }).emit(changed(remainingDraft === null ? "clean" : "changed"));
    },
    FailedChange: ($, { issue }) =>
      $.evolve({
        submitted: issue === "unconfirmed" ? $.model.submitted : null,
        issue,
        saving: false,
      }).emit(
        changed(issue === "unconfirmed" ? issue : $.model.draft === null ? "clean" : "changed"),
      ),
  },
  view: (h, { draft, submitted, issue, saving, retrying }) => {
    const { preparation, choices } = h.queries;
    const current = available(preparation);
    const lastKnown = AsyncResult.getOrElse(preparation, () => null);
    const eligible = available(choices);
    const { members, suspended } = h.props;
    const heading = h.id("preparation-heading");
    const summary = h.id("preparation-selection");
    const picked = draft === null ? "" : choiceKey(draft.choice);
    const lastChoices = AsyncResult.getOrElse(choices, () => null);
    const options = lastChoices?._tag === "Available" ? lastChoices.choices : [];
    const hasPicked = draft !== null && options.some((item) => choiceKey(item) === picked);
    const busy = saving || readWaiting(preparation) || readWaiting(choices);
    const aligned = !!current?.canLink && !!eligible?.canLink && sameRevisions(current, eligible);

    const staleDraft =
      draft !== null &&
      AsyncResult.isSuccess(preparation) &&
      !busy &&
      (!current?.canLink ||
        draft.timeZone !== h.props.timeZone ||
        !sameRevisions(draft.base, current) ||
        (aligned && !hasPicked));

    const review = staleDraft || issue !== null;
    const canSubmit = !busy && !review && aligned && hasPicked;

    const selection =
      draft !== null &&
      !review &&
      aligned &&
      sameRevisions(draft.base, current) &&
      hasPicked &&
      members.some(
        ({ id, version }) =>
          id === draft.choice.target.memberId && version === draft.choice.target.memberVersion,
      )
        ? draft.choice
        : null;

    const outOfSync = current?.canLink && eligible !== null && !sameRevisions(current, eligible);

    const loadFailed =
      AsyncResult.isFailure(preparation) || AsyncResult.isFailure(choices) || (!busy && outOfSync);

    const unavailable =
      AsyncResult.isSuccess(preparation) && Predicate.isTagged(preparation.value, "Unavailable")
        ? unavailableLabels[preparation.value.reason]
        : null;

    const retryable = issue === "unconfirmed" && !linkUsesOtherZone(submitted, h.props.timeZone);

    const optionLabel = (choice: typeof PreparationChoice.Type) =>
      [choice.title, preparationSlotDetails(choice, members)].join(" · ");

    const status = (message: string) =>
      Text(h, { element: h.p.attr("role", "status"), children: [message] });

    const alert = (message: string) =>
      Text(h, { element: h.p.attr("role", "alert"), tone: "warning", children: [message] });

    return h.section
      .class("event-preparation-editor")
      .attrs({
        "aria-labelledby": heading,
        "data-prevent-idle": draft !== null || submitted !== null ? "" : undefined,
        inert: suspended ? "" : undefined,
        hidden: suspended ? "" : undefined,
      })
      .children(
        Stack(h, {
          gap: "small",
          children: [
            Separator(h),
            Heading(h, {
              level: 3,
              id: heading,
              size: "subtitle",
              children: ["Departure preparation"],
            }),
            AsyncResult.isInitial(preparation) && status("Loading preparation…"),
            unavailable !== null && Text(h, { children: [unavailable] }),
            loadFailed &&
              Row(h, {
                grow: "first",
                children: [
                  Text(h, {
                    element: h.p.attr("role", "alert"),
                    tone: "danger",
                    children: ["Couldn’t load departure preparation."],
                  }),
                  Button(h, {
                    iconOnly: true,
                    label: "Retry preparation",
                    icon: refreshCw,
                    disabled: saving,
                    pending: retrying,
                    keepFocusWhenDisabled: true,
                    onPress: Message.ClickedRetryLoad(),
                  }),
                ],
              }),
            retrying && status("Retrying preparation…"),
            lastKnown?._tag === "Available" &&
              PreparationItemsNoDeps(h, {
                props: {
                  checklist: lastKnown,
                  zoneReview: h.props.zoneReview,
                  members,
                  timeZone: h.props.timeZone,
                  canComplete: !suspended && (current?.canLink ?? false),
                  waiting:
                    suspended ||
                    saving ||
                    !AsyncResult.isSuccess(preparation) ||
                    preparation.waiting ||
                    issue !== null,
                  unlink:
                    current === null
                      ? undefined
                      : {
                          version: current.version,
                          enabled: !suspended && !saving && !preparation.waiting && issue === null,
                        },
                },
                onEmit: {
                  RequestedUnlink: Message.ClickedUnlink,
                  Opened: () => undefined,
                  Closed: () => undefined,
                },
              }),
            current !== null &&
              !current.canLink &&
              Text(h, { children: ["The leave-by time has passed."] }),
            current?.canLink &&
              AsyncResult.isInitial(choices) &&
              status("Loading eligible chores…"),
            aligned &&
              options.length === 0 &&
              draft === null &&
              Text(h, { children: ["No eligible personal chores."] }),
            (options.length > 0 || draft !== null) &&
              Stack(h, {
                element: h.form.on("submit", Message.SubmittedLink()),
                gap: "small",
                children: [
                  Field(h, {
                    kind: "popup",
                    key: "preparation-slot",
                    label: "Personal chore",
                    disabled: busy || review || !aligned,
                    control: (field) =>
                      Select(h, {
                        field,
                        value: picked,
                        options: [
                          { value: "", label: "Choose a chore" },
                          ...(draft !== null && !hasPicked
                            ? [{ value: picked, label: optionLabel(draft.choice), disabled: true }]
                            : []),
                          ...options.map((choice) => ({
                            value: choiceKey(choice),
                            label: optionLabel(choice),
                          })),
                        ],
                        onSelect: (key) => Message.ChangedSlot({ key }),
                      }),
                  }),
                  Row(h, {
                    justify: "end",
                    grow: selection === null ? undefined : "first",
                    gap: "small",
                    children: [
                      selection !== null &&
                        Text(h, {
                          element: h.p.id(summary).attr("dir", "auto"),
                          tone: "muted",
                          children: [optionLabel(selection)],
                        }),
                      Button(h, {
                        type: "submit",
                        label: "Link",
                        accessibleLabel: "Link chore",
                        disabled: !canSubmit,
                        describedBy: selection !== null && canSubmit ? summary : undefined,
                      }),
                    ],
                  }),
                ],
              }),
            saving && status("Saving preparation…"),
            !saving &&
              (issue === "conflict" || (staleDraft && issue === null)) &&
              alert(
                "The event or eligible chores changed. Review the latest preparation before saving.",
              ),
            (issue === "time-zone-changed" || linkUsesOtherZone(submitted, h.props.timeZone)) &&
              alert(
                "The household time zone changed. Review the latest preparation before saving.",
              ),
            issue === "unavailable" &&
              alert("This change is no longer available for the departure."),
            retryable &&
              alert("The change couldn’t be confirmed. Retry it or review the latest preparation."),
            review &&
              !saving &&
              Row(h, {
                justify: "end",
                gap: "small",
                children: [
                  Button(h, {
                    label: "Review",
                    accessibleLabel: "Review latest preparation",
                    disabled:
                      busy ||
                      !AsyncResult.isSuccess(preparation) ||
                      (draft !== null && current?.canLink === true && !aligned),
                    onPress: Message.ClickedReviewLatest(),
                  }),
                  retryable &&
                    Button(h, {
                      iconOnly: true,
                      label: "Retry preparation change",
                      icon: refreshCw,
                      onPress: Message.ClickedRetryChange(),
                    }),
                ],
              }),
          ],
        }),
      );
  },
});

export function eventPreparationEditor<M>(
  h: Html.H<M>,
  occurrence: Occurrence | undefined,
  timeZone: string,
  members: ReadonlyArray<typeof Member.Type>,
  suspended: boolean,
  zoneReview: typeof ZoneReview.Type | undefined,
  onChange: (change: DepartureChange) => M,
) {
  if (occurrence === undefined) return undefined;

  const {
    event: { calendarId },
    uid,
  } = occurrence;

  return EventPreparationEditorNoDeps(h, {
    key: JSON.stringify([calendarId, uid]),
    props: { params: { calendarId, uid }, timeZone, members, suspended, zoneReview },
    onEmit: { ChangedDeparture: onChange },
  });
}

function linkUsesOtherZone(submitted: typeof PreparationChange.Type | null, timeZone: string) {
  return (
    submitted !== null &&
    Predicate.isTagged(submitted.change, "Link") &&
    submitted.change.timeZone !== timeZone
  );
}
