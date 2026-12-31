import { shownReadValue } from "#domain/api/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { HiddenText } from "#components/ui/hidden-text";
import { List, ListRow } from "#components/ui/list-row";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Progress } from "#components/ui/progress";
import { readWaiting } from "#api/queries/retry-failed-read";
import { GetMemberRewards } from "../queries/get-member-rewards.ts";
import { ListRewards } from "../queries/list-rewards.ts";
import type { MemberRewards } from "@fridgedoor/domain/rewards";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { RewardsApi } from "#api/services/api";
import { HouseholdConnection } from "#household-changes/services/household-changes";
import "./rewards-progress.css";

const RetryArea = Schema.Literals(["account", "catalog"]);

const Message = UiSchema.TaggedEnum({
  ObservedAccount: {},
  ObservedCatalog: {},
  EndedCelebration: { key: Schema.String },
  ToggledCatalog: {},
  FocusedRetry: { area: RetryArea },
  BlurredRetry: { area: RetryArea },
  ClickedRetry: { area: RetryArea },
  FinishedRetry: {},
  RequestedRefresh: {},
  LostUpdates: {},
  ChangedConnectivity: { online: Schema.Boolean },
});

const GoalObservation = Schema.Struct({ key: Schema.String, reached: Schema.Boolean });

const ProgressHeading = Html.ref("RewardsProgressHeading", "h2");

const BrowseCatalog = Html.ref("BrowseRewardsCatalog", "button");

/**
 * On a short wall, focusing the catalog button can leave its outline above
 * the viewport. A later account read can also move it by the height of the
 * goal. Reveal only the still-focused button, without moving focus back.
 */
export const RevealCatalogToggle = Mount.make(
  "RevealCatalogToggle",
  { args: { account: Schema.Boolean, catalog: Schema.Boolean } },
  (row: HTMLElement, _, changes) => {
    const { documentElement } = row.ownerDocument;
    let focusScroll: number | undefined;

    const reveal = () => {
      const { activeElement } = row.ownerDocument;

      if (
        !activeElement ||
        !row.contains(activeElement) ||
        !activeElement.matches(":focus-visible")
      )
        return;

      const rect = activeElement.getBoundingClientRect();
      const style = getComputedStyle(activeElement);
      const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);

      if (rect.top < ring || rect.bottom + ring > documentElement.clientHeight) {
        row.scrollIntoView({ block: "center", inline: "nearest" });
      }

      focusScroll = documentElement.scrollTop;
    };

    const afterRead = () => {
      if (focusScroll === documentElement.scrollTop) reveal();
    };

    return Effect.acquireRelease(
      Effect.sync(() => row.addEventListener("focusin", reveal)),
      () => Effect.sync(() => row.removeEventListener("focusin", reveal)),
    ).pipe(
      Effect.andThen(Stream.runForEach(changes, () => Effect.sync(afterRead))),
      Effect.as(Component.noop),
    );
  },
);

const focusAfterRetry = (area: typeof RetryArea.Type) =>
  area === "account"
    ? HtmlCommand.focus(ProgressHeading, () => Component.noop)
    : HtmlCommand.focus(BrowseCatalog, () => Component.noop);

export class RefreshRewardsProgress extends Command.Service<RefreshRewardsProgress>()(
  "rewards/RefreshRewardsProgress",
  {
    invalidates: () => [GetMemberRewards, ListRewards],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

function matchingAccount(
  result: AsyncResult.AsyncResult<MemberRewards, unknown>,
  memberId: string | null,
) {
  return AsyncResult.isSuccess(result) && result.value.memberId === memberId
    ? result.value
    : undefined;
}

const stars = (count: number) => `${count} ${count === 1 ? "star" : "stars"}`;

function activeGoal(account: MemberRewards) {
  const { goal, memberId, memberIncarnation, goalVersion, balance } = account;

  if (goal === null || goal.reward.archived) return null;

  return {
    key: JSON.stringify([
      memberId,
      memberIncarnation,
      goalVersion,
      goal.reward.id,
      goal.reward.version,
    ]),
    reached: goal.starsToGo === 0 && balance.shortfall === 0,
  };
}

export const RewardsProgressNoDeps = Html.component({
  name: "RewardsProgress",
  props: Schema.Struct({
    memberId: Schema.NullOr(Id),
    mode: Schema.Literals(["routine", "today"]),
    density: Schema.optional(Schema.Literal("wall")),
  }),
  model: Schema.Struct({
    online: Schema.Boolean,
    browsing: Schema.Boolean,
    observed: Schema.NullOr(GoalObservation),
    celebrated: Schema.NullOr(Schema.String),
    celebrating: Schema.NullOr(Schema.String),
    focusedRetry: Schema.NullOr(RetryArea),
    retrying: Schema.NullOr(RetryArea),
  }),
  message: Message,
  restore: false,
  queries: {
    account: {
      query: GetMemberRewards,
      dropPrevious: true,
      args: ({ props }) => (props.memberId !== null ? { memberId: props.memberId } : undefined),
      onChange: () => Message.ObservedAccount(),
    },
    catalog: {
      query: ListRewards,
      dropPrevious: true,
      args: ({ model }) => (model.browsing ? {} : undefined),
      onChange: (result) => (AsyncResult.isSuccess(result) ? Message.ObservedCatalog() : undefined),
    },
  },
}).make({
  init: () => ({
    online: true,
    browsing: false,
    observed: null,
    celebrated: null,
    celebrating: null,
    focusedRetry: null,
    retrying: null,
  }),
  update: {
    ObservedAccount: ($) => {
      const result = $.queries.account;

      if (AsyncResult.isFailure(result) && $.model.observed === null) return $.model;
      const account = $.model.online ? matchingAccount(result, $.props.memberId) : undefined;

      const goal = account === undefined || $.props.mode !== "routine" ? null : activeGoal(account);
      const previous = $.model.observed;

      const observed = result.waiting
        ? goal !== null && previous?.key === goal.key
          ? previous
          : null
        : goal;

      const crossed =
        !result.waiting &&
        observed?.reached === true &&
        previous?.key === observed.key &&
        !previous.reached &&
        $.model.celebrated !== observed.key;

      const next = $.evolve({
        observed,
        celebrating:
          observed?.reached && (crossed || $.model.celebrating === observed.key)
            ? observed.key
            : null,
        celebrated: crossed ? observed.key : $.model.celebrated,
      });

      return account !== undefined && $.model.focusedRetry === "account"
        ? next.evolve({ focusedRetry: null }).run(focusAfterRetry("account"))
        : next;
    },
    ObservedCatalog: ($) =>
      $.model.focusedRetry === "catalog" && AsyncResult.isSuccess($.queries.catalog)
        ? $.evolve({ focusedRetry: null }).run(focusAfterRetry("catalog"))
        : $.model,
    EndedCelebration: ($, { key }) =>
      $.model.celebrating === key ? $.evolve({ celebrating: null }) : $.model,
    ToggledCatalog: ($) => {
      if ($.props.mode !== "routine") return $.model;

      const next = $.evolve({ browsing: !$.model.browsing });

      return $.model.focusedRetry === "catalog"
        ? next.evolve({ focusedRetry: null }).run(focusAfterRetry("catalog"))
        : next;
    },
    FocusedRetry: ($, { area }) => $.evolve({ focusedRetry: area }),
    BlurredRetry: ($, { area }) =>
      $.model.focusedRetry === area ? $.evolve({ focusedRetry: null }) : $.model,
    ClickedRetry: ($, { area }) =>
      $.model.online &&
      $.props.memberId !== null &&
      (area === "account" || ($.props.mode === "routine" && $.model.browsing)) &&
      $.model.retrying === null &&
      AsyncResult.isFailure<unknown, unknown>($.queries[area])
        ? $.evolve({ retrying: area }).run(
            RefreshRewardsProgress.make().pipe(
              Command.as(Message.FinishedRetry()),
              Command.afterRefetch("8 seconds"),
            ),
          )
        : $.model,
    FinishedRetry: ($) => $.evolve({ retrying: null }),
    RequestedRefresh: ($) => ($.model.online ? $.run(RefreshRewardsProgress.make()) : $.model),
    LostUpdates: ($) =>
      $.model.online ? $.evolve({ observed: null, celebrating: null }) : $.model,
    ChangedConnectivity: ($, { online }) => {
      if (online === $.model.online) return $.model;

      const next = $.evolve({ online, observed: null, celebrating: null, focusedRetry: null });

      if (online || $.model.focusedRetry === null) return next;

      return next.run(focusAfterRetry($.model.focusedRetry));
    },
  },
  subscriptions: ({ model, props }) =>
    props.memberId === null
      ? []
      : [
          HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
          model.celebrating !== null &&
            Subscription.make("rewards-goal-celebration", model.celebrating, (key) =>
              Stream.fromEffect(
                Effect.sleep("5 seconds").pipe(Effect.as(Message.EndedCelebration({ key }))),
              ),
            ),
          model.online && HtmlSubscription.onWindow("focus", Message.RequestedRefresh()),
          model.online &&
            HtmlSubscription.onVisibility((visible) =>
              visible ? Message.RequestedRefresh() : undefined,
            ),
          model.online &&
            Subscription.make(
              "rewards-progress-changes",
              Stream.unwrap(HouseholdConnection).pipe(
                Stream.map((event) =>
                  event === "disconnected" ? Message.LostUpdates() : Message.RequestedRefresh(),
                ),
              ),
            ),
        ],
  view: (h, { online, browsing, celebrating, retrying }) => {
    const { density, memberId, mode } = h.props;
    const { account: accountRead, catalog: catalogRead } = h.queries;
    const lastAccount = shownReadValue(accountRead);
    const account = lastAccount?.memberId === memberId ? lastAccount : undefined;

    const goal = account?.goal;
    const observation = account === undefined ? null : activeGoal(account);
    const reached = observation?.reached === true;

    const showCelebration =
      AsyncResult.isSuccess(accountRead) && reached && celebrating === observation.key;

    const headingId = h.id("rewards-progress-heading");
    const catalogId = h.id("rewards-catalog");
    const heading = mode === "routine" ? h.h3 : h.h2;

    const retry = (area: typeof RetryArea.Type, label: string) => {
      const button = Button(h, {
        iconOnly: true,
        label,
        icon: refreshCw,
        disabled: retrying !== null && retrying !== area,
        pending: retrying === area,
        onPress: Message.ClickedRetry({ area }),
      });

      const alert = Alert(h, {
        tone: "danger",
        live: true,
        message:
          area === "catalog" ? "Couldn’t load available rewards." : "Couldn’t check your stars.",
      });

      return Stack(h, {
        gap: "small",
        children: [
          alert,
          Row(h, {
            element: h.div
              .on("focusin", Message.FocusedRetry({ area }))
              .on("focusout", Message.BlurredRetry({ area })),
            children: [button],
          }),
          retrying === area &&
            Text(h, { element: h.p.attr("role", "status"), children: ["Refreshing rewards…"] }),
        ],
      });
    };

    const reading = (waiting: boolean, label: string, content: View.Element<typeof Message.Type>) =>
      h.div
        .class("rewards-progress-read")
        .attr("aria-busy", waiting ? "true" : undefined)
        .children(
          h.div.class("rewards-progress-reading").children(content),
          waiting &&
            h.div.class("rewards-progress-refreshing").children(Text(h, { children: [label] })),
        );

    const catalog = () => {
      const available = shownReadValue(catalogRead)?.filter(({ archived }) => !archived);

      if (available === undefined)
        return AsyncResult.isFailure(catalogRead)
          ? retry("catalog", "Retry rewards catalog")
          : Text(h, {
              children: [online ? "Loading rewards…" : "Connect to see available rewards."],
            });

      return reading(
        readWaiting(catalogRead),
        "Loading rewards…",
        available.length === 0
          ? Text(h, { children: ["There are no rewards available yet."] })
          : List(h, {
              children: available.map((reward) =>
                ListRow(h, {
                  key: reward.id,
                  title: reward.name,
                  trailing: Text(h, { numbers: true, children: [stars(reward.starCost)] }),
                }),
              ),
            }),
      );
    };

    const noGoal = "You don’t have a reward goal yet.";

    const balance = (count: number) =>
      Text(h, { strong: true, numbers: true, children: [`${stars(count)} available`] });

    const progress = () => {
      if (memberId === null)
        return Text(h, {
          children: ["Choose a person in the Today filter to see their rewards progress."],
        });

      if (account === undefined) {
        if (AsyncResult.isFailure(accountRead)) return retry("account", "Refresh rewards");

        if (!online) return Text(h, { children: ["You’re offline. Connect to see your stars."] });

        const line = Text(h, { children: ["Checking your stars…"] });

        return mode === "routine"
          ? h.div.class("rewards-progress-loading").children(
              h.div.attr("aria-hidden", "true").children(
                Stack(h, {
                  gap: "small",
                  children: [balance(0), Text(h, { children: [noGoal] })],
                }),
              ),
              h.div.children(line),
            )
          : line;
      }

      const starsTowardGoal =
        goal == null ? 0 : Math.min(account.balance.available, goal.reward.starCost);

      return reading(
        readWaiting(accountRead),
        "Checking your stars…",
        Stack(h, {
          gap: "small",
          children: [
            mode === "today" &&
              Text(h, { element: h.p.attr("dir", "auto"), children: [account.memberName] }),
            balance(account.balance.available),
            account.balance.shortfall > 0 &&
              Text(h, {
                children: [
                  `Your next ${stars(account.balance.shortfall)} will cover the shortfall.`,
                ],
              }),
            goal == null
              ? Text(h, { children: [noGoal] })
              : Stack(h, {
                  gap: "small",
                  children: [
                    Text(h, {
                      children: [
                        "Goal · ",
                        h.strong.attr("dir", "auto").children(goal.reward.name),
                      ],
                    }),
                    goal.reward.archived
                      ? Text(h, { children: ["This reward is no longer available."] })
                      : Stack(h, {
                          gap: "small",
                          children: [
                            Progress(h, {
                              key: "rewards-goal",
                              label: "Stars toward your reward goal",
                              labelHidden: true,
                              value: starsTowardGoal,
                              max: goal.reward.starCost,
                              valueText: `${starsTowardGoal} of ${stars(goal.reward.starCost)}`,
                            }),
                            reached
                              ? h.div
                                  .attr("data-celebrating", showCelebration ? "" : undefined)
                                  .children(
                                    Text(h, {
                                      strong: true,
                                      tone: "accent",
                                      children: [
                                        h.span
                                          .class("rewards-goal-star")
                                          .attr("aria-hidden", "true")
                                          .children("★"),
                                        " Goal reached!",
                                      ],
                                    }),
                                  )
                              : Text(h, { children: [`${stars(goal.starsToGo)} to go`] }),
                          ],
                        }),
                  ],
                }),
          ],
        }),
      );
    };

    const toggle = Button(h, {
      label: browsing ? "Hide" : "Show",
      accessibleLabel: browsing ? "Hide rewards" : "Show rewards",
      ref: BrowseCatalog,
      expanded: browsing,
      controls: catalogId,
      onPress: Message.ToggledCatalog(),
    });

    const body = Stack(h, {
      children: [
        reportReadOutage(h, [
          ...(account !== undefined ? [accountRead] : []),
          ...(memberId !== null && mode === "routine" && browsing ? [catalogRead] : []),
        ]),
        Text(h, {
          element: heading.ref(ProgressHeading).attrs({ id: headingId, tabindex: "-1" }),
          strong: true,
          children: ["Rewards progress"],
        }),
        progress(),
        mode === "routine" &&
          Row(h, {
            element: h.div.onMount(
              RevealCatalogToggle({
                account: account !== undefined,
                catalog: AsyncResult.isSuccess(catalogRead),
              }),
            ),
            children: [toggle],
          }),
        mode === "routine" &&
          h.div
            .attrs({ id: catalogId, hidden: browsing ? undefined : "" })
            .children(browsing && catalog()),
        mode === "routine" &&
          HiddenText(h, {
            element: h.p.attr("role", "status"),
            children: [
              showCelebration && goal != null ? `Goal reached! ${goal.reward.name}` : null,
            ],
          }),
      ],
    });

    const card = Card(h, { children: [body] });

    return h.section
      .class("rewards-progress")
      .attrs({ "aria-labelledby": headingId, "data-density": density })
      .children(card);
  },
});

export const rewardsProgressLayer = Layer.mergeAll(
  RefreshRewardsProgress.layer,
  HouseholdConnection.layer,
  Layer.merge(GetMemberRewards.layer, ListRewards.layer).pipe(Layer.provide(RewardsApi.layer)),
);

export const RewardsProgress = RewardsProgressNoDeps.pipe(Component.provide(rewardsProgressLayer));
