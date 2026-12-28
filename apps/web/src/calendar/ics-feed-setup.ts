import { plus } from "#components/ui/icons/plus";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { IconButton } from "#components/ui/icon-button";
import { Heading } from "#components/ui/heading";
import { Grid } from "#components/ui/grid";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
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
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Field } from "#components/ui/field";
import { Select } from "#components/ui/select";
import { CalendarFeedsApi, MembersApi } from "../services/api.ts";
import { calendarTimeZones } from "./calendar-time-zones.ts";
import { ForwardToSelect } from "../components/forward-to-select.ts";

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

const Feed = Html.ref("IcsFeed", "div");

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
  props: Schema.Struct({
    defaultTimeZone: Schema.NullOr(TimeZone),
    headingLevel: Schema.optionalKey(Schema.Literals([3, 4])),
    editingCalendar: Schema.optionalKey(Schema.Boolean),
  }),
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
      const empty = guide && !available && AsyncResult.isSuccess(aliasesResult);

      const retryAlert =
        retry &&
        Alert(h, {
          tone: "danger",
          live: true,
          message: "Couldn’t check for available ICS feeds.",
          action: IconButton(h, {
            icon: refreshCw,
            label: "Retry feed choices",
            disabled: readWaiting(aliasesResult),
            onPress: Message.ClickedRefreshChoices(),
          }),
        });

      const addButton =
        canOpen &&
        h.div.children(
          Button(h, {
            label: "ICS subscription",
            accessibleLabel: "Add ICS subscription",
            icon: plus,
            ref: AddSubscription,
            disabled: h.props.defaultTimeZone === null,
            onPress: Message.ClickedAddSubscription(),
          }),
        );

      const container = guide
        ? h.div
            .attr("tabindex", "-1")
            .attr("role", "group")
            .attr("aria-label", "ICS feeds")
            .onMount(KeepPanelFocus({ controls: retry ? ["retry"] : [] }))
        : h.div;

      return Stack(h, {
        element: container.attr("hidden", empty || subscribed || retry || canOpen ? undefined : ""),
        children: [
          empty &&
            Text(h, {
              element: h.p.attr("role", "status"),
              tone: "muted",
              children: ["No ICS feeds are available."],
            }),
          subscribed &&
            Text(h, {
              element: h.p.ref(Feedback).attr("role", "status").attr("tabindex", "-1"),
              tone: "muted",
              children: ["Subscription added."],
            }),
          retryAlert,
          addButton,
        ],
      });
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

    const refreshChoices = IconButton(h, {
      icon: refreshCw,
      key: "refresh",
      label: "Refresh choices",
      disabled: busy || readWaiting(aliasesResult) || readWaiting(membersResult),
      onPress: Message.ClickedRefreshChoices(),
    });

    const cancel = Button(h, {
      key: "cancel",
      label: "Cancel",
      disabled: busy,
      onPress: Message.ClickedCancel(),
    });

    const confirming =
      busy &&
      Text(h, {
        element: h.p.attr("role", "status"),
        tone: "muted",
        children: ["Confirming subscription…"],
      });

    if (!available) {
      const unavailableNotice = unconfirmed
        ? "Couldn’t confirm the subscription. Check the calendar list before trying again."
        : failedAliases
          ? "Couldn’t load feed choices. Your choices are still here."
          : "No feeds are available. Your choices are still here.";

      const unavailableAlert = Alert(h, {
        tone: "danger",
        live: true,
        message: busy ? undefined : unavailableNotice,
      });

      return Stack(h, {
        children: [
          confirming,
          unavailableAlert,
          Row(h, { justify: "end", gap: "small", children: [refreshChoices, cancel] }),
        ],
      });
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

    const noticeAlert = Alert(h, {
      tone: issue === null ? "warning" : "danger",
      live: true,
      message: busy ? undefined : (notice ?? undefined),
    });

    const locked = busy || unconfirmed;

    const feedField = Field(h, {
      key: "feed",
      label: "Feed",
      disabled: locked,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          required: true,
          placeholder: "Choose a feed",
          value: draft.aliasId,
          options: [
            ...(missingAlias && draft.aliasId !== null
              ? [{ value: draft.aliasId, label: "Unavailable feed", disabled: true }]
              : []),
            ...aliases.map(({ id, label }) => ({ value: id, label })),
          ],
          onSelect: (value) =>
            isAliasId(value) ? Message.SelectedFeed({ aliasId: value }) : undefined,
        }),
    });

    const ownerField = Field(h, {
      key: "owner",
      label: "Owner",
      disabled: locked,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          required: true,
          placeholder: "Choose an owner",
          value: draft.ownerId === undefined ? null : ownerValue(draft.ownerId),
          options: [
            { value: "none", label: "No owner" },
            ...(missingOwner && draft.ownerId != null
              ? [{ value: ownerValue(draft.ownerId), label: "Unavailable member", disabled: true }]
              : []),
            ...members.map(({ id, name }) => ({ value: ownerValue(id), label: name })),
          ],
          onSelect: (value) => selectedOwner(value),
        }),
    });

    const zoneField = Field(h, {
      key: "time-zone",
      label: "Time zone",
      disabled: locked,
      kind: "popup",
      control: (field) =>
        Select(h, {
          field,
          value: draft.timeZone,
          options: calendarTimeZones(draft.timeZone).map((zone) => ({ value: zone, label: zone })),
          onSelect: (value) =>
            isTimeZone(value) ? Message.SelectedTimeZone({ timeZone: value }) : undefined,
        }),
    });

    const refreshShown =
      (failedMembers ||
        failedAliases ||
        missingAlias ||
        missingOwner ||
        issue === "unavailable" ||
        issue === "owner") &&
      refreshChoices;

    const submit = Button(h, {
      key: "submit",
      label: unconfirmed ? "Retry subscription" : "Subscribe",
      variant: h.props.editingCalendar ? "secondary" : "primary",
      type: "submit",
      pending: busy,
      disabled: cannotSubmit,
    });

    return Stack(h, {
      element: h.form
        .attr("novalidate", "")
        .attr("aria-labelledby", "ics-feed-setup-heading")
        .on("submit", Message.SubmittedSubscription()),
      children: [
        Heading(h, {
          level: h.props.headingLevel ?? 3,
          size: "subtitle",
          id: "ics-feed-setup-heading",
          children: ["Add ICS subscription"],
        }),
        confirming,
        noticeAlert,
        Grid(h, {
          minColumn: "medium",
          children: [
            h.div.ref(Feed).attr("tabindex", "-1").onMount(ForwardToSelect()).children(feedField),
            ownerField,
            zoneField,
          ],
        }),
        Row(h, { gap: "small", justify: "end", children: [refreshShown, cancel, submit] }),
      ],
    });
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
