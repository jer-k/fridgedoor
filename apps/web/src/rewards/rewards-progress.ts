import { GetMemberRewards, ListRewards } from "#queries/rewards";
import type { MemberRewards } from "@fridgedoor/domain/rewards";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { RewardsApi } from "../services/api.ts";
import { HouseholdConnection } from "../services/household-changes.ts";
import "./rewards-progress.css";

const Message = UiSchema.TaggedEnum({
  ObservedAccount: {},
  ToggledCatalog: {},
  RequestedRefresh: {},
  LostUpdates: {},
  ChangedConnectivity: { online: Schema.Boolean },
});

const GoalObservation = Schema.Struct({ key: Schema.String, reached: Schema.Boolean });

export class RefreshRewardsProgress extends Command.Service<RefreshRewardsProgress>()(
  "rewards/RefreshRewardsProgress",
  {
    invalidates: () => [GetMemberRewards, ListRewards],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

const current = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;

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
    celebrating: Schema.Boolean,
  }),
  message: Message,
  restore: false,
  queries: {
    account: {
      query: GetMemberRewards,
      dropPrevious: true,
      args: ({ model, props }) =>
        model.online && props.memberId !== null ? { memberId: props.memberId } : undefined,
      onChange: () => Message.ObservedAccount(),
    },
    catalog: {
      query: ListRewards,
      dropPrevious: true,
      args: ({ model }) => (model.online && model.browsing ? {} : undefined),
    },
  },
}).make({
  init: () => ({
    online: true,
    browsing: false,
    observed: null,
    celebrated: null,
    celebrating: false,
  }),
  update: {
    ObservedAccount: ($) => {
      if ($.props.mode !== "routine") return $.model;

      const result = $.queries.account;

      if (result.waiting) return $.evolve({ celebrating: false });

      const account = current(result);

      const observed =
        $.model.online && account?.memberId === $.props.memberId ? activeGoal(account) : null;

      const previous = $.model.observed;

      const celebrating =
        observed !== null &&
        observed.reached &&
        previous?.key === observed.key &&
        !previous.reached &&
        $.model.celebrated !== observed.key;

      return $.evolve({
        observed,
        celebrating,
        celebrated: celebrating ? observed.key : $.model.celebrated,
      });
    },
    ToggledCatalog: ($) =>
      $.props.mode === "routine" ? $.evolve({ browsing: !$.model.browsing }) : $.model,
    RequestedRefresh: ($) => ($.model.online ? $.run(RefreshRewardsProgress.make()) : $.model),
    LostUpdates: ($) =>
      $.model.online
        ? $.evolve({ observed: null, celebrating: false }).run(RefreshRewardsProgress.make())
        : $.model,
    ChangedConnectivity: ($, { online }) =>
      online === $.model.online
        ? $.model
        : $.evolve({ online, observed: null, celebrating: false }),
  },
  subscriptions: ({ model, props }) =>
    props.memberId === null
      ? []
      : [
          HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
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
  view: (h, { online, browsing, celebrating }) => {
    const { density, memberId, mode } = h.props;
    const reading = current(h.queries.account);
    const account = online && reading?.memberId === memberId ? reading : undefined;
    const goal = account?.goal;
    const reached = account !== undefined && activeGoal(account)?.reached === true;
    const headingId = h.id("rewards-progress-heading");
    const catalogId = h.id("rewards-catalog");
    const heading = mode === "routine" ? h.h3 : h.h2;

    const refresh = () =>
      h.button
        .class("editor-button")
        .attr("type", "button")
        .on("click", Message.RequestedRefresh())
        .children("Refresh rewards");

    const catalog = () => {
      if (!online) return h.p("Connect to see available rewards.");

      const entries = current(h.queries.catalog);

      if (entries === undefined)
        return h.div(
          h.p
            .attr("role", "status")
            .children(
              h.queries.catalog.waiting || AsyncResult.isInitial(h.queries.catalog)
                ? "Loading rewards…"
                : "Couldn’t load available rewards.",
            ),
          account !== undefined && AsyncResult.isFailure(h.queries.catalog) && refresh(),
        );

      const available = entries.filter(({ archived }) => !archived);

      return available.length === 0
        ? h.p("There are no rewards available yet.")
        : h.ul
            .class("rewards-progress-catalog")
            .children(
              available.map((reward) =>
                h.li
                  .key(reward.id)
                  .children(
                    h.strong.attr("dir", "auto").children(reward.name),
                    h.span(stars(reward.starCost)),
                  ),
              ),
            );
    };

    const progress = () => {
      if (memberId === null)
        return h.p("Choose a person in the Today filter to see their rewards progress.");

      if (!online)
        return h.p.attr("role", "status").children("You’re offline. Connect to see your stars.");

      if (account === undefined) {
        const loading = h.queries.account.waiting || AsyncResult.isInitial(h.queries.account);

        return h.div(
          h.p
            .attr("role", "status")
            .children(loading ? "Checking your stars…" : "Couldn’t check your stars."),
          !loading && refresh(),
        );
      }

      return h.div.class("rewards-progress-account").children(
        mode === "today" && h.p.attr("dir", "auto").children(account.memberName),
        h.p(h.strong(`${stars(account.balance.available)} available`)),
        account.balance.shortfall > 0 &&
          h.p(`Your next ${stars(account.balance.shortfall)} will cover the shortfall.`),
        goal == null
          ? h.p("You don’t have a reward goal yet.")
          : h.div.class("rewards-progress-goal").children(
              h.p("Goal · ", h.strong.attr("dir", "auto").children(goal.reward.name)),
              goal.reward.archived
                ? h.p("This reward is no longer available.")
                : [
                    h.progress.attrs({
                      "aria-label": "Stars toward your reward goal",
                      max: String(goal.reward.starCost),
                      value: String(Math.min(account.balance.available, goal.reward.starCost)),
                    }),
                    reached
                      ? h.p
                          .class("rewards-progress-reached")
                          .attr("data-celebrating", celebrating ? "" : undefined)
                          .children(
                            h.span.attr("aria-hidden", "true").children("★"),
                            " Goal reached!",
                          )
                      : h.p(`${stars(goal.starsToGo)} to go`),
                  ],
            ),
      );
    };

    return h.section
      .class("rewards-progress", mode === "today" && "today-rewards-progress")
      .attrs({ "aria-labelledby": headingId, "data-density": density })
      .children(
        heading.attr("id", headingId).children("Rewards progress"),
        progress(),
        mode === "routine" &&
          h.div.class("rewards-progress-browse").children(
            h.button
              .class("editor-button")
              .attrs({
                type: "button",
                "aria-expanded": browsing ? "true" : "false",
                "aria-controls": catalogId,
              })
              .on("click", Message.ToggledCatalog())
              .children(browsing ? "Hide rewards" : "Browse rewards"),
            h.div
              .attrs({ id: catalogId, hidden: browsing ? undefined : "" })
              .children(browsing && catalog()),
          ),
        mode === "routine" &&
          h.p
            .class("rewards-progress-announcement")
            .attr("role", "status")
            .children(
              reached && celebrating && goal != null ? `Goal reached! ${goal.reward.name}` : null,
            ),
      );
  },
});

export const rewardsProgressLayer = Layer.mergeAll(
  RefreshRewardsProgress.layer,
  HouseholdConnection.layer,
  Layer.merge(GetMemberRewards.layer, ListRewards.layer).pipe(Layer.provide(RewardsApi.layer)),
);

export const RewardsProgress = RewardsProgressNoDeps.pipe(Component.provide(rewardsProgressLayer));
