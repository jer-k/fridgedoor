import { readWaiting } from "#queries/retry-failed-read";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { SetupProgress } from "../household/setup-progress.ts";
import { ListCalendars, ListEventOccurrences } from "#queries/calendar";
import { ListIcsFeedAliases } from "#queries/list-ics-feed-aliases";
import { ListMembers } from "#queries/list-members";
import { TimeZone } from "@fridgedoor/calendar/model";
import { IcsFeedAliasId, IcsFeedAliasSubscription } from "@fridgedoor/domain/ics-feed-aliases";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { CalendarFeedsApi, MembersApi } from "../services/api.ts";
import { calendarTimeZones } from "./calendar-time-zones.ts";

const Draft = Schema.Struct({
  aliasId: Schema.NullOr(IcsFeedAliasId),
  ownerId: Schema.optionalKey(Schema.NullOr(Id)),
  timeZone: TimeZone,
});

const Issue = Schema.Literals([
  "conflict",
  "unavailable",
  "owner",
  "feed",
  "invalid",
  "unconfirmed",
]);

const issueText = {
  conflict: "A calendar already uses this feed. Review the calendars above or choose another feed.",
  unavailable: "The selected feed is no longer available. Choose another feed or refresh choices.",
  owner: "The selected owner is unavailable. Choose a household member or No owner.",
  feed: "Couldn’t sync the feed. Your choices are still here. Try again later.",
  invalid: "The server rejected this subscription. Check your choices before trying again.",
  unconfirmed: "Couldn’t confirm the subscription. Retry with the same choices when connected.",
} satisfies Record<typeof Issue.Type, string>;

/** Actions and safe outcomes for setting up a provisioned ICS feed. */
export const IcsFeedSetupMessage = UiSchema.TaggedEnum({
  ClickedAddSubscription: {},
  SelectedFeed: { aliasId: IcsFeedAliasId },
  SelectedOwner: { ownerId: Schema.NullOr(Id) },
  SelectedTimeZone: { timeZone: TimeZone },
  SubmittedSubscription: {},
  ClickedRefreshChoices: {},
  ClickedCancel: {},
  SucceededSubscribe: {},
  FailedSubscribe: { issue: Issue },
});

const Message = IcsFeedSetupMessage;

/** Refetches the provisioned feeds and members. */
export class RefreshIcsFeedChoices extends Command.Service<RefreshIcsFeedChoices>()(
  "calendar/RefreshIcsFeedChoices",
  { args: {}, invalidates: () => [ListIcsFeedAliases, ListMembers] },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

/** Subscribes by opaque alias ID using the initial owner and time zone. */
export class SubscribeIcsFeed extends Command.Service<SubscribeIcsFeed>()(
  "calendar/SubscribeIcsFeed",
  {
    args: { aliasId: IcsFeedAliasId, payload: IcsFeedAliasSubscription },
    success: Message,
    invalidates: () => [ListCalendars, ListEventOccurrences, ListIcsFeedAliases, ListMembers],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarFeedsApi,
      (api) =>
        ({ aliasId, payload }) =>
          api.icsFeedAliases.subscribe({ params: { aliasId }, payload }).pipe(
            Effect.match({
              onSuccess: () => Message.SucceededSubscribe(),
              onFailure: (error) => {
                if (Predicate.isTagged("Conflict")(error))
                  return Message.FailedSubscribe({ issue: "conflict" });

                if (Predicate.isTagged("NotFound")(error)) {
                  return Message.FailedSubscribe({
                    issue:
                      error.id !== aliasId && error.id === payload.ownerId
                        ? "owner"
                        : "unavailable",
                  });
                }

                if (Predicate.isTagged("SubscriptionFeedError")(error))
                  return Message.FailedSubscribe({ issue: "feed" });

                if (Predicate.isTagged("InvalidCalendarRequest")(error))
                  return Message.FailedSubscribe({ issue: "invalid" });

                return Message.FailedSubscribe({ issue: "unconfirmed" });
              },
            }),
          ),
    ),
  );
}

const AddSubscription = Html.ref("AddIcsSubscription", "button");

const Feed = Html.ref("IcsFeed", "select");

const Feedback = Html.ref("IcsFeedFeedback", "p");

const isAliasId = Schema.is(IcsFeedAliasId);

const isMemberId = Schema.is(Id);

const isTimeZone = Schema.is(TimeZone);

const ownerValue = (id: string | null) => (id === null ? "none" : `member:${id}`);

function selectedOwner(value: string) {
  if (value === "none") return Message.SelectedOwner({ ownerId: null });

  if (!value.startsWith("member:")) return undefined;

  const ownerId = value.slice("member:".length);

  return isMemberId(ownerId) ? Message.SelectedOwner({ ownerId }) : undefined;
}

/** Inline Calendar Settings setup for a provisioned ICS feed. */
export const IcsFeedSetupNoDeps = Html.component({
  name: "IcsFeedSetup",
  props: Schema.Struct({ defaultTimeZone: Schema.NullOr(TimeZone) }),
  model: Schema.Struct({
    draft: Schema.NullOr(Draft),
    busy: Schema.Boolean,
    issue: Schema.NullOr(Issue),
    subscribed: Schema.Boolean,
  }),
  restore: false,
  reads: {
    setup: {
      owner: SetupProgress,
      optional: true,
      report: ({ draft }) => (draft === null ? null : "calendars"),
    },
  },
  message: Message,
  queries: {
    aliases: { query: ListIcsFeedAliases, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
  },
}).make({
  init: () => ({ draft: null, busy: false, issue: null, subscribed: false }),
  update: {
    ClickedAddSubscription: ($) => {
      const aliases = $.queries.aliases;

      if (
        $.props.defaultTimeZone === null ||
        $.model.draft !== null ||
        !AsyncResult.isSuccess(aliases) ||
        aliases.value.length === 0
      )
        return $.model;

      return $.evolve({
        draft: { aliasId: null, timeZone: $.props.defaultTimeZone },
        issue: null,
        subscribed: false,
      }).run(HtmlCommand.focus(Feed, () => Component.noop));
    },
    SelectedFeed: ($, { aliasId }) => {
      const { draft, busy, issue } = $.model;

      if (draft === null || busy || issue === "unconfirmed" || draft.aliasId === aliasId)
        return $.model;

      return $.evolve({ draft: { ...draft, aliasId }, issue: issue === "owner" ? issue : null });
    },
    SelectedOwner: ($, { ownerId }) => {
      const { draft, busy, issue } = $.model;

      if (draft === null || busy || issue === "unconfirmed") return $.model;

      return $.evolve({ draft: { ...draft, ownerId }, issue: issue === "owner" ? null : issue });
    },
    SelectedTimeZone: ($, { timeZone }) => {
      const { draft, busy, issue } = $.model;

      if (draft === null || busy || issue === "unconfirmed") return $.model;

      return $.evolve({ draft: { ...draft, timeZone }, issue: issue === "invalid" ? null : issue });
    },
    ClickedRefreshChoices: ($) => $.run(RefreshIcsFeedChoices.make({})),
    ClickedCancel: ($) => {
      if ($.model.busy) return $.model;

      return $.evolve({ draft: null, issue: null }).run(
        HtmlCommand.focus(AddSubscription, () => Component.noop),
      );
    },
    SubmittedSubscription: ($) => {
      const { draft, busy, issue } = $.model;

      if (
        draft?.aliasId == null ||
        draft.ownerId === undefined ||
        busy ||
        issue === "conflict" ||
        issue === "owner"
      )
        return $.model;

      const { aliases, members } = $.queries;
      const { aliasId, ownerId, timeZone } = draft;

      if (issue !== "unconfirmed") {
        if (!AsyncResult.isSuccess(aliases) || !aliases.value.some(({ id }) => id === aliasId))
          return $.model;

        if (
          ownerId !== null &&
          (!AsyncResult.isSuccess(members) || !members.value.some(({ id }) => id === ownerId))
        )
          return $.model;
      }

      return $.evolve({ busy: true, issue: null }).run(
        SubscribeIcsFeed.make({ aliasId, payload: { ownerId, timeZone } }).pipe(
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    SucceededSubscribe: ($) =>
      $.evolve({ draft: null, busy: false, issue: null, subscribed: true }).run(
        HtmlCommand.focus(Feedback, () => Component.noop),
      ),
    FailedSubscribe: ($, { issue }) => $.evolve({ busy: false, issue }),
  },
  view: (h, { draft, busy, issue, subscribed }) => {
    const aliasesResult = h.queries.aliases;
    const membersResult = h.queries.members;
    const aliases = AsyncResult.getOrElse(aliasesResult, () => []);
    const members = AsyncResult.getOrElse(membersResult, () => []);
    const available = aliases.length > 0;
    const canOpen = available && AsyncResult.isSuccess(aliasesResult);

    if (draft === null) {
      const guide = h.reads.setup !== undefined;
      const retry = guide && AsyncResult.isFailure(aliasesResult);
      const container = h.div.class("calendar-ics-setup");

      return (
        guide
          ? container
              .attr("tabindex", "-1")
              .attr("role", "group")
              .attr("aria-label", "ICS feeds")
              .onMount(KeepPanelFocus({ controls: retry ? ["retry"] : [] }))
          : container
      ).children(
        guide &&
          !available &&
          AsyncResult.isSuccess(aliasesResult) &&
          h.p.attr("role", "status").children("No ICS feeds are available."),
        subscribed &&
          h.p
            .ref(Feedback)
            .attr("role", "status")
            .attr("tabindex", "-1")
            .children("Subscription added."),
        retry &&
          h.div(
            h.p.attr("role", "alert").children("Couldn’t check for available ICS feeds."),
            h.button
              .class("editor-button")
              .attr("type", "button")
              .attr("aria-disabled", readWaiting(aliasesResult) ? "true" : undefined)
              .on("click", () =>
                readWaiting(aliasesResult) ? undefined : Message.ClickedRefreshChoices(),
              )
              .children("Retry feed choices"),
          ),
        canOpen &&
          h.button
            .class("editor-button")
            .attr("type", "button")
            .ref(AddSubscription)
            .disabled(h.props.defaultTimeZone === null)
            .on("click", Message.ClickedAddSubscription())
            .children("Add ICS subscription"),
      );
    }

    const missingAlias = draft.aliasId !== null && !aliases.some(({ id }) => id === draft.aliasId);
    const missingOwner = draft.ownerId != null && !members.some(({ id }) => id === draft.ownerId);
    const unconfirmed = issue === "unconfirmed";
    const failedAliases = AsyncResult.isFailure(aliasesResult);
    const failedMembers = AsyncResult.isFailure(membersResult);
    const alert = issue === null ? null : issueText[issue];

    const notice =
      alert ??
      (failedAliases
        ? "Couldn’t load feed choices."
        : missingAlias
          ? issueText.unavailable
          : missingOwner || failedMembers
            ? "Choose No owner or refresh the household member choices."
            : null);

    const refreshChoices = h.button
      .class("editor-button")
      .attr("type", "button")
      .disabled(busy || readWaiting(aliasesResult) || readWaiting(membersResult))
      .on("click", Message.ClickedRefreshChoices())
      .children("Refresh choices");

    const cancel = h.button
      .class("editor-button")
      .attr("type", "button")
      .disabled(busy)
      .on("click", Message.ClickedCancel())
      .children("Cancel");

    if (!available) {
      const unavailableNotice = unconfirmed
        ? "Couldn’t confirm the subscription. Check the calendar list before trying again."
        : failedAliases
          ? "Couldn’t load feed choices. Your choices are still here."
          : "No feeds are available. Your choices are still here.";

      return h.div
        .class("calendar-ics-setup")
        .children(
          h.p
            .attr("role", busy ? "status" : "alert")
            .children(busy ? "Confirming subscription…" : unavailableNotice),
          h.div.class("calendar-settings-actions").children(refreshChoices, cancel),
        );
    }

    const cannotSubmit =
      draft.aliasId === null ||
      draft.ownerId === undefined ||
      issue === "conflict" ||
      issue === "owner" ||
      (!unconfirmed &&
        (missingAlias ||
          failedAliases ||
          (draft.ownerId !== null && (!AsyncResult.isSuccess(membersResult) || missingOwner))));

    return h.form
      .class("member-form calendar-settings-form calendar-ics-setup")
      .attr("aria-labelledby", "ics-feed-setup-heading")
      .on("submit", Message.SubmittedSubscription())
      .children(
        h.h3.attr("id", "ics-feed-setup-heading").children("Add ICS subscription"),
        busy && h.p.attr("role", "status").children("Confirming subscription…"),
        !busy &&
          notice !== null &&
          h.p
            .attr("role", issue === null ? "status" : "alert")
            .class("editor-error")
            .children(notice),
        h.fieldset.disabled(busy || unconfirmed).children(
          h.div.class("editor-grid").children(
            h.label.class("editor-field").children(
              "Feed",
              h.select
                .ref(Feed)
                .attr("aria-required", "true")
                .value(draft.aliasId ?? "")
                .on("change", ({ value }) =>
                  isAliasId(value) ? Message.SelectedFeed({ aliasId: value }) : undefined,
                )
                .children(
                  h.option.key("").attr("value", "").disabled(true).children("Choose a feed"),
                  missingAlias &&
                    h.option
                      .key(draft.aliasId ?? "")
                      .attr("value", draft.aliasId ?? "")
                      .disabled(true)
                      .children("Unavailable feed"),
                  aliases.map(({ id, label }) =>
                    h.option.key(id).attr("value", id).children(label),
                  ),
                ),
            ),
            h.label.class("editor-field").children(
              "Owner",
              h.select
                .attr("aria-required", "true")
                .value(draft.ownerId === undefined ? "" : ownerValue(draft.ownerId))
                .on("change", ({ value }) => selectedOwner(value))
                .children(
                  h.option.key("").attr("value", "").disabled(true).children("Choose an owner"),
                  h.option.key("none").attr("value", "none").children("No owner"),
                  missingOwner &&
                    draft.ownerId != null &&
                    h.option
                      .key(ownerValue(draft.ownerId))
                      .attr("value", ownerValue(draft.ownerId))
                      .disabled(true)
                      .children("Unavailable member"),
                  members.map(({ id, name }) =>
                    h.option.key(ownerValue(id)).attr("value", ownerValue(id)).children(name),
                  ),
                ),
            ),
            h.label.class("editor-field").children(
              "Time zone",
              h.select
                .value(draft.timeZone)
                .on("change", ({ value }) =>
                  isTimeZone(value) ? Message.SelectedTimeZone({ timeZone: value }) : undefined,
                )
                .children(
                  calendarTimeZones(draft.timeZone).map((zone) =>
                    h.option.key(zone).attr("value", zone).children(zone),
                  ),
                ),
            ),
          ),
        ),
        h.div.class("editor-actions").children(
          (failedMembers ||
            failedAliases ||
            missingAlias ||
            missingOwner ||
            issue === "unavailable" ||
            issue === "owner") &&
            refreshChoices,
          cancel,
          h.button
            .class("editor-button editor-primary")
            .attr("type", "submit")
            .disabled(!busy && cannotSubmit)
            .attr("aria-disabled", busy ? "true" : undefined)
            .children(busy ? "Subscribing…" : unconfirmed ? "Retry subscription" : "Subscribe"),
        ),
      );
  },
});

/** Guided subscription setup with the typed household API and catalog query. */
export const IcsFeedSetup = IcsFeedSetupNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListIcsFeedAliases.layer,
      ListMembers.layer,
      RefreshIcsFeedChoices.layer,
      SubscribeIcsFeed.layer,
    ).pipe(Layer.provide([CalendarFeedsApi.layer, MembersApi.layer])),
  ),
);
