import { readWaiting } from "#api/queries/retry-failed-read";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Grid } from "#components/ui/grid";
import { Heading } from "#components/ui/heading";
import { HiddenText } from "#components/ui/hidden-text";
import { Separator } from "#components/ui/separator";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { pencil } from "#components/ui/icons/pencil";
import { plus } from "#components/ui/icons/plus";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Input } from "#components/ui/input";
import { NumberInput } from "#components/ui/number-input";
import { Progress } from "#components/ui/progress";
import { Select } from "#components/ui/select";
import { ListMembers } from "#members/queries/list-members";
import { GetMemberRewards } from "../queries/get-member-rewards.ts";
import { ListRewardReceipts } from "../queries/list-reward-receipts.ts";
import { ListRewards } from "../queries/list-rewards.ts";
import type { Member } from "@fridgedoor/domain/members";
import {
  maxRewardStarCost,
  MemberRewards,
  Reward,
  RewardCreate,
  RewardGoalWrite,
  RewardReceipt,
  RewardRedemption,
  RewardUpdate,
} from "@fridgedoor/domain/rewards";
import { Id, Version } from "@fridgedoor/domain/shared";
import { DateTime, Effect, Layer, Option, Predicate, Queue, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Mount, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { ForwardToSelect } from "#components/forward-to-select";
import { MembersApi, RewardsApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";
import { guardConfirmationPress } from "#components/confirmation-press";
import { chevronDown } from "#components/ui/icons/chevron-down";
import { chevronUp } from "#components/ui/icons/chevron-up";
import "./rewards-settings.css";

const CatalogDraft = Schema.Struct({
  original: Schema.NullOr(Reward),
  createId: Schema.NullOr(Id),
  name: Schema.String,
  cost: Schema.String,
});

const CatalogChange = UiSchema.TaggedEnum({
  Create: { payload: RewardCreate, retryId: Schema.NullOr(Id) },
  Edit: { rewardId: Id, payload: RewardUpdate },
  Archive: { rewardId: Id, version: Version },
});

const Review = Schema.Struct({ member: MemberRewards, reward: Reward });

type Review = typeof Review.Type;

const Pending = Schema.Struct({ review: Review, payload: RewardRedemption });

const PendingJson = Schema.fromJsonString(Pending);

const pendingKey = "fridgedoor.pending-reward-redemption";

const Redemption = UiSchema.TaggedEnum({
  Reviewing: { review: Review },
  Sending: { review: Review, retry: Schema.Boolean },
  Unconfirmed: { pending: Pending, deferred: Schema.Boolean },
  Changed: { review: Review },
  Insufficient: { review: Review, available: Schema.Finite },
  Conflict: { review: Review },
  Confirmed: { receipt: RewardReceipt },
});

const GoalDraft = Schema.Struct({
  memberId: Id,
  incarnation: Version,
  goalVersion: Version,
  reward: Reward,
});

const Message = UiSchema.TaggedEnum({
  ToggledRewards: {},
  Refreshed: {},
  ChangedMembers: { memberIds: Schema.Array(Id) },
  PickedMember: { id: Id },
  PickedGoal: { id: Schema.String },
  ResetGoalDraft: {},
  SavedGoal: {},
  ClearedGoal: { memberId: Id, incarnation: Version, goalVersion: Version },
  FinishedGoal: { issue: Schema.NullOr(Schema.String) },
  AddedReward: {},
  EditedReward: { id: Id },
  ReviewedArchive: { id: Id },
  CanceledCatalog: {},
  ChangedName: { value: Schema.String },
  ChangedCost: { value: Schema.String },
  ReviewedLatestReward: {},
  SubmittedReward: {},
  ArchivedReward: {},
  FinishedCatalog: { issue: Schema.NullOr(Schema.String), createId: Schema.NullOr(Id) },
  ReviewedRedemption: { id: Id },
  ResumedRedemption: {},
  ClosedRedemption: {},
  IgnoredConfirmationPress: {},
  SpentStars: {},
  RetriedRedemption: {},
  RestoredRedemption: { pending: Schema.NullOr(Pending) },
  FinishedRedemption: { result: Redemption },
});

type Message = typeof Message.Type;

export { Message as RewardsSettingsMessage };

const CatalogHeading = Html.ref("RewardCatalogHeading", "h3");

const RewardName = Html.ref("RewardName", "input");

const ArchiveHeading = Html.ref("ArchiveRewardHeading", "h4");

const AccountHeading = Html.ref("RewardAccountHeading", "h3");

/** The library `Select` takes no ref, so the element around its field takes focus for it. */
const GoalSelect = Html.ref("RewardGoalSelect", "div");

/** Library dialog titles take no ref, so the content under the title takes its focus. */
const RedemptionPanel = Html.ref("RedemptionPanel", "div");

function readPending() {
  try {
    return Option.getOrNull(
      Schema.decodeUnknownOption(PendingJson)(window.sessionStorage.getItem(pendingKey)),
    );
  } catch {
    return null;
  }
}

function writePending(pending: typeof Pending.Type | null) {
  try {
    if (pending === null) window.sessionStorage.removeItem(pendingKey);
    else window.sessionStorage.setItem(pendingKey, Schema.encodeSync(PendingJson)(pending));
  } catch {
    return;
  }
}

class RestoreRedemption extends Command.Service<RestoreRedemption>()(
  "household/RestoreRedemption",
  {
    success: Message,
  },
) {
  static readonly layer = this.toLayer(() =>
    Effect.sync(() => Message.RestoredRedemption({ pending: readPending() })),
  );
}

const rewardReads = () => [ListRewards, GetMemberRewards, ListRewardReceipts];

class RefreshRewards extends Command.Service<RefreshRewards>()("household/RefreshRewards", {
  invalidates: () => [...rewardReads(), ListMembers],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class WriteCatalog extends Command.Service<WriteCatalog>()("household/WriteRewardCatalog", {
  args: { change: CatalogChange },
  success: Message,
  invalidates: rewardReads,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      RewardsApi,
      ({ rewards }) =>
        ({ change }) =>
          Effect.suspend(() => {
            const createId = CatalogChange.guards.Create(change)
              ? (change.retryId ?? SecureRandom.uuidV4Unsafe())
              : null;

            const write = CatalogChange.match(change, {
              Create: ({ payload }) =>
                rewards.create({ payload: { ...payload, id: createId ?? payload.id } }),
              Edit: ({ rewardId, payload }) => rewards.update({ params: { rewardId }, payload }),
              Archive: ({ rewardId, version }) =>
                rewards.archive({ params: { rewardId }, payload: { version } }),
            });

            return write.pipe(
              Effect.timeout("10 seconds"),
              Effect.match({
                onSuccess: () => Message.FinishedCatalog({ issue: null, createId }),
                onFailure: (error) =>
                  Message.FinishedCatalog({
                    issue:
                      Predicate.isTagged(error, "Conflict") || Predicate.isTagged(error, "NotFound")
                        ? "The catalog changed. Check its latest entries before trying again."
                        : "Couldn’t confirm the catalog change. Check the latest catalog and try again.",
                    createId,
                  }),
              }),
            );
          }),
    ),
  );
}

class WriteGoal extends Command.Service<WriteGoal>()("household/WriteRewardGoal", {
  args: { memberId: Id, payload: RewardGoalWrite },
  success: Message,
  invalidates: ({ memberId }) => [GetMemberRewards.entry({ memberId }), ListRewards],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      RewardsApi,
      ({ rewards }) =>
        ({ memberId, payload }) =>
          rewards.setGoal({ params: { memberId }, payload }).pipe(
            Effect.timeout("10 seconds"),
            Effect.match({
              onSuccess: () => Message.FinishedGoal({ issue: null }),
              onFailure: (error) =>
                Message.FinishedGoal({
                  issue:
                    Predicate.isTagged(error, "Conflict") ||
                    Predicate.isTagged(error, "RewardReviewChanged") ||
                    Predicate.isTagged(error, "NotFound")
                      ? "The goal or reward changed. Choose Discard goal change and check the latest details."
                      : "Couldn’t confirm the goal change. Check the latest goal before trying again.",
                }),
            }),
          ),
    ),
  );
}

class RedeemReward extends Command.Service<RedeemReward>()("household/RedeemReward", {
  args: { review: Review, original: Schema.NullOr(RewardRedemption) },
  success: Message,
  invalidates: rewardReads,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      RewardsApi,
      ({ rewards }) =>
        ({ review, original }) =>
          Effect.gen(function* () {
            const { member, reward } = review;

            const payload = original ?? {
              requestId: SecureRandom.uuidV4Unsafe(),
              memberId: member.memberId,
              rewardId: reward.id,
              rewardVersion: reward.version,
              balanceVersion: member.balance.version,
              confirmed: true as const,
            };

            const pending = { payload, review };
            writePending(pending);

            const result = yield* rewards.redeem({ payload }).pipe(
              Effect.timeout("10 seconds"),
              Effect.match({
                onSuccess: (receipt) => Redemption.Confirmed({ receipt }),
                onFailure: (error) => {
                  if (Predicate.isTagged(error, "RewardReviewChanged"))
                    return Redemption.Changed({ review });

                  if (Predicate.isTagged(error, "InsufficientRewardStars"))
                    return Redemption.Insufficient({ review, available: error.available });

                  if (Predicate.isTagged(error, "Conflict")) return Redemption.Conflict({ review });

                  return Redemption.Unconfirmed({ pending, deferred: false });
                },
              }),
            );

            if (!Redemption.guards.Unconfirmed(result)) writePending(null);

            return Message.FinishedRedemption({ result });
          }),
    ),
  );
}

const GuardSpendPress = Mount.makeStream("GuardSpendPress", {}, (wrapper: HTMLElement) =>
  Stream.callback<Message>((queue) =>
    Effect.callback<never>((_, signal) => {
      guardConfirmationPress(
        wrapper,
        performance.now() + 500,
        () => Queue.offerUnsafe(queue, Message.IgnoredConfirmationPress()),
        signal,
      );
    }),
  ),
);

const Model = Schema.Struct({
  open: Schema.Boolean,
  restored: Schema.Boolean,
  memberId: Schema.NullOr(Id),
  memberIds: Schema.Array(Id),
  draft: Schema.NullOr(CatalogDraft),
  archive: Schema.NullOr(Reward),
  catalogBusy: Schema.Boolean,
  catalogIssue: Schema.NullOr(Schema.String),
  goalDraft: Schema.NullOr(GoalDraft),
  goalBusy: Schema.Boolean,
  goalIssue: Schema.NullOr(Schema.String),
  redemption: Schema.NullOr(Redemption),
  reviewTriggerId: Schema.NullOr(Id),
  confirmationPressIgnored: Schema.Boolean,
});

type Model = typeof Model.Type;

const redemptionIsOpen = (redemption: Model["redemption"]) =>
  redemption !== null && (!Redemption.guards.Unconfirmed(redemption) || !redemption.deferred);

const settled = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) && !result.waiting ? result.value : undefined;

const latest = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined;

const activeReward = (rewards: readonly Reward[] | undefined, id: string) =>
  rewards?.find((reward) => reward.id === id && !reward.archived);

function reviewIsCurrent(
  { member, reward }: Review,
  current: MemberRewards | undefined,
  rewards: readonly Reward[] | undefined,
) {
  return (
    current !== undefined &&
    current.memberId === member.memberId &&
    current.memberName === member.memberName &&
    current.memberIncarnation === member.memberIncarnation &&
    current.balance.version === member.balance.version &&
    activeReward(rewards, reward.id)?.version === reward.version
  );
}

function goalIsCurrent(
  draft: typeof GoalDraft.Type,
  current: MemberRewards | undefined,
  rewards: readonly Reward[] | undefined,
) {
  return (
    current !== undefined &&
    current.memberId === draft.memberId &&
    current.memberIncarnation === draft.incarnation &&
    current.goalVersion === draft.goalVersion &&
    activeReward(rewards, draft.reward.id)?.version === draft.reward.version
  );
}

const makeReward = Schema.decodeUnknownOption(RewardCreate);

const props = Schema.Struct({
  headingLevel: Schema.optionalKey(Schema.Literal(3)),
  locale: Schema.String,
  timeZone: Schema.NullOr(Schema.String),
});

export const RewardsSettingsNoDeps = Html.component({
  name: "RewardsSettings",
  props,
  model: Model,
  message: Message,
  restore: false,
  queries: {
    members: {
      query: ListMembers,
      args: ({ model }) => (model.open ? {} : undefined),
      onChange: (result) => {
        const members = settled(result);

        return members === undefined
          ? undefined
          : Message.ChangedMembers({ memberIds: members.map(({ id }) => id) });
      },
    },
    catalog: { query: ListRewards, args: ({ model }) => (model.open ? {} : undefined) },
    account: {
      query: GetMemberRewards,
      dropPrevious: true,
      args: ({ model }) =>
        model.open && model.memberId !== null ? { memberId: model.memberId } : undefined,
    },
    accounts: {
      queryMany: GetMemberRewards,
      args: ({ model }) => (model.open ? model.memberIds.map((memberId) => ({ memberId })) : []),
    },
    history: { query: ListRewardReceipts, args: ({ model }) => (model.open ? {} : undefined) },
  },
}).make({
  init: ($) =>
    $.set({
      open: false,
      restored: false,
      memberId: null,
      memberIds: [],
      draft: null,
      archive: null,
      catalogBusy: false,
      catalogIssue: null,
      goalDraft: null,
      goalBusy: false,
      goalIssue: null,
      redemption: null,
      reviewTriggerId: null,
      confirmationPressIgnored: false,
    }).run(RestoreRedemption.make({})),
  subscriptions: ({ model }) => [
    model.open &&
      Subscription.make(
        "rewards-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.Refreshed())),
      ),
  ],
  update: {
    ToggledRewards: ($) => {
      const { open, draft, archive, goalDraft, catalogBusy, goalBusy, redemption } = $.model;

      return draft ||
        archive ||
        goalDraft ||
        catalogBusy ||
        goalBusy ||
        redemptionIsOpen(redemption)
        ? $.model
        : $.evolve({ open: !open, goalIssue: null, catalogIssue: null });
    },
    Refreshed: ($) => ($.model.open ? $.run(RefreshRewards.make({})) : $.model),
    ChangedMembers: ($, { memberIds }) => {
      const { memberId, goalDraft, goalBusy } = $.model;

      if (!$.model.open) return $.model;

      if (goalDraft !== null || goalBusy || (memberId !== null && memberIds.includes(memberId)))
        return $.evolve({ memberIds });

      return $.evolve({ memberIds, memberId: memberIds[0] ?? null, goalIssue: null });
    },
    PickedMember: ($, { id }) =>
      $.model.goalDraft === null &&
      !$.model.goalBusy &&
      latest($.queries.members)?.some((member) => member.id === id)
        ? $.evolve({ memberId: id, goalIssue: null })
        : $.model,
    PickedGoal: ($, { id }) => {
      const account = latest($.queries.account);
      const reward = activeReward(latest($.queries.catalog), id);

      if ($.model.goalBusy || account === undefined || account.memberId !== $.model.memberId)
        return $.model;

      if (id === "") return $.evolve({ goalDraft: null, goalIssue: null });

      if (reward === undefined) return $.model;

      return $.evolve({
        goalIssue: null,
        goalDraft: {
          memberId: account.memberId,
          incarnation: account.memberIncarnation,
          goalVersion: account.goalVersion,
          reward,
        },
      });
    },
    ResetGoalDraft: ($) => {
      if ($.model.goalBusy) return $.model;

      const members = latest($.queries.members) ?? [];

      const memberId = members.some(({ id }) => id === $.model.memberId)
        ? $.model.memberId
        : (members[0]?.id ?? null);

      return $.evolve({ goalDraft: null, goalIssue: null, memberId }).run(
        memberId === $.model.memberId && latest($.queries.account) !== undefined
          ? HtmlCommand.focus(GoalSelect, () => Component.noop)
          : HtmlCommand.focus(AccountHeading, () => Component.noop),
      );
    },
    SavedGoal: ($) => {
      const { goalDraft, goalBusy } = $.model;
      const account = settled($.queries.account);

      if (
        goalBusy ||
        $.model.goalIssue !== null ||
        goalDraft === null ||
        !goalIsCurrent(goalDraft, account, settled($.queries.catalog))
      )
        return $.model;

      return $.evolve({ goalBusy: true }).run(
        WriteGoal.make({
          memberId: goalDraft.memberId,
          payload: {
            goalVersion: goalDraft.goalVersion,
            reward: { id: goalDraft.reward.id, version: goalDraft.reward.version },
          },
        }).pipe(Command.afterRefetch("4 seconds")),
      );
    },
    ClearedGoal: ($, { memberId, incarnation, goalVersion }) => {
      const account = settled($.queries.account);

      if (
        $.model.goalBusy ||
        $.model.goalDraft !== null ||
        $.model.goalIssue !== null ||
        account === undefined ||
        account.memberId !== memberId ||
        account.memberIncarnation !== incarnation ||
        account.goalVersion !== goalVersion ||
        account.goal === null
      )
        return $.model;

      return $.evolve({ goalBusy: true }).run(
        WriteGoal.make({
          memberId,
          payload: { goalVersion, reward: null },
        }).pipe(Command.afterRefetch("4 seconds")),
      );
    },
    FinishedGoal: ($, { issue }) =>
      $.evolve({
        goalBusy: false,
        goalIssue: issue,
        goalDraft: issue === null ? null : $.model.goalDraft,
      }).run(
        latest($.queries.account) === undefined
          ? HtmlCommand.focus(AccountHeading, () => Component.noop)
          : HtmlCommand.focus(GoalSelect, () => Component.noop),
      ),
    AddedReward: ($) =>
      $.model.draft ||
      $.model.archive ||
      $.model.catalogBusy ||
      settled($.queries.catalog) === undefined
        ? $.model
        : $.evolve({
            draft: { original: null, createId: null, name: "", cost: "" },
            catalogIssue: null,
          }).run(HtmlCommand.focus(RewardName, () => Component.noop)),
    EditedReward: ($, { id }) => {
      const reward = activeReward(settled($.queries.catalog), id);

      if ($.model.draft || $.model.archive || $.model.catalogBusy || reward === undefined)
        return $.model;

      return $.evolve({
        draft: {
          original: reward,
          createId: null,
          name: reward.name,
          cost: reward.starCost > maxRewardStarCost ? "" : String(reward.starCost),
        },
        catalogIssue: null,
      }).run(HtmlCommand.focus(RewardName, () => Component.noop));
    },
    ReviewedArchive: ($, { id }) => {
      const reward = activeReward(settled($.queries.catalog), id);

      if ($.model.draft || $.model.archive || $.model.catalogBusy || reward === undefined)
        return $.model;

      return $.evolve({ archive: reward, catalogIssue: null }).run(
        HtmlCommand.focus(ArchiveHeading, () => Component.noop),
      );
    },
    CanceledCatalog: ($) =>
      $.model.catalogBusy
        ? $.model
        : $.evolve({ draft: null, archive: null, catalogIssue: null }).run(
            HtmlCommand.focus(CatalogHeading, () => Component.noop),
          ),
    ChangedName: ($, { value }) =>
      $.model.catalogBusy || $.model.draft === null
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, name: value } }),
    ChangedCost: ($, { value }) =>
      $.model.catalogBusy || $.model.draft === null
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, cost: value } }),
    ReviewedLatestReward: ($) => {
      const { draft, catalogBusy } = $.model;

      if (catalogBusy || !draft?.original) return $.model;
      const original = activeReward(settled($.queries.catalog), draft.original.id);

      return original === undefined
        ? $.model
        : $.evolve({ draft: { ...draft, original }, catalogIssue: null }).run(
            HtmlCommand.focus(RewardName, () => Component.noop),
          );
    },
    SubmittedReward: ($) => {
      const { draft, catalogBusy, catalogIssue } = $.model;
      const catalog = settled($.queries.catalog);

      if (catalogBusy || draft === null || catalog === undefined) return $.model;

      const { original, name, cost, createId } = draft;

      if (createId !== null && catalog.some(({ id }) => id === createId)) return $.model;

      if (
        original !== null &&
        (catalogIssue !== null || activeReward(catalog, original.id)?.version !== original.version)
      )
        return $.model;

      const parsed = makeReward({
        id: original?.id ?? createId ?? "new",
        name: name.trim(),
        starCost: Number(cost),
      });

      if (Option.isNone(parsed)) return $.model;

      const payload = parsed.value;

      const change =
        original === null
          ? CatalogChange.Create({ payload, retryId: createId })
          : CatalogChange.Edit({
              rewardId: original.id,
              payload: {
                name: payload.name,
                starCost: payload.starCost,
                version: original.version,
              },
            });

      return $.evolve({ catalogBusy: true, catalogIssue: null }).run(
        WriteCatalog.make({ change }).pipe(Command.afterRefetch("4 seconds")),
      );
    },
    ArchivedReward: ($) => {
      const { archive, catalogBusy, catalogIssue } = $.model;

      if (
        catalogBusy ||
        catalogIssue !== null ||
        archive === null ||
        activeReward(settled($.queries.catalog), archive.id)?.version !== archive.version
      )
        return $.model;

      return $.evolve({ catalogBusy: true }).run(
        WriteCatalog.make({
          change: CatalogChange.Archive({ rewardId: archive.id, version: archive.version }),
        }).pipe(Command.afterRefetch("4 seconds")),
      );
    },
    FinishedCatalog: ($, { issue, createId }) => {
      const { draft } = $.model;

      const next = $.evolve({
        catalogBusy: false,
        catalogIssue: issue,
        draft: draft === null || issue === null ? null : { ...draft, createId },
        archive: issue === null ? null : $.model.archive,
      });

      return issue === null
        ? next.run(HtmlCommand.focus(CatalogHeading, () => Component.noop))
        : next;
    },
    ReviewedRedemption: ($, { id }) => {
      const member = settled($.queries.account);
      const reward = activeReward(settled($.queries.catalog), id);

      if (
        !$.model.restored ||
        $.model.redemption !== null ||
        member === undefined ||
        reward === undefined ||
        member.balance.available < reward.starCost
      )
        return $.model;

      return $.evolve({
        redemption: Redemption.Reviewing({ review: { member, reward } }),
        reviewTriggerId: id,
        confirmationPressIgnored: false,
      });
    },
    ClosedRedemption: ($) => {
      const { redemption } = $.model;

      if (redemption === null || Redemption.guards.Sending(redemption)) return $.model;

      return Redemption.guards.Unconfirmed(redemption)
        ? $.evolve({
            redemption: Redemption.Unconfirmed({ pending: redemption.pending, deferred: true }),
            confirmationPressIgnored: false,
          })
        : $.evolve({ redemption: null, confirmationPressIgnored: false });
    },
    ResumedRedemption: ($) => {
      const { redemption } = $.model;

      if (redemption === null || !Redemption.guards.Unconfirmed(redemption) || !redemption.deferred)
        return $.model;

      return $.evolve({
        redemption: Redemption.Unconfirmed({ pending: redemption.pending, deferred: false }),
        reviewTriggerId: null,
        confirmationPressIgnored: false,
      });
    },
    IgnoredConfirmationPress: ($) =>
      redemptionIsOpen($.model.redemption) ? $.evolve({ confirmationPressIgnored: true }) : $.model,
    SpentStars: ($) => {
      const { redemption } = $.model;

      if (redemption === null || !Redemption.guards.Reviewing(redemption)) return $.model;

      const { review } = redemption;

      if (!reviewIsCurrent(review, settled($.queries.account), settled($.queries.catalog)))
        return $.model;

      return $.evolve({
        redemption: Redemption.Sending({ review, retry: false }),
        confirmationPressIgnored: false,
      }).run(
        RedeemReward.make({ review, original: null }),
        HtmlCommand.focus(RedemptionPanel, () => Component.noop),
      );
    },
    RetriedRedemption: ($) => {
      const { redemption } = $.model;

      if (redemption === null || !Redemption.guards.Unconfirmed(redemption) || redemption.deferred)
        return $.model;

      const { review, payload } = redemption.pending;

      return $.evolve({
        redemption: Redemption.Sending({ review, retry: true }),
        confirmationPressIgnored: false,
      }).run(
        RedeemReward.make({ review, original: payload }),
        HtmlCommand.focus(RedemptionPanel, () => Component.noop),
      );
    },
    RestoredRedemption: ($, { pending }) =>
      pending === null
        ? $.evolve({ restored: true })
        : $.evolve({
            restored: true,
            redemption: Redemption.Unconfirmed({ pending, deferred: true }),
          }),
    FinishedRedemption: ($, { result }) =>
      $.evolve({ redemption: result, confirmationPressIgnored: false }).run(
        HtmlCommand.focus(RedemptionPanel, () => Component.noop),
      ),
  },
  view: (h, model) => RewardsView(h, model),
});

type RewardsH = Html.H<Message> & {
  readonly props: typeof props.Type;
  readonly queries: {
    readonly members: AsyncResult.AsyncResult<readonly (typeof Member.Type)[], unknown>;
    readonly catalog: AsyncResult.AsyncResult<readonly Reward[], unknown>;
    readonly account: AsyncResult.AsyncResult<MemberRewards, unknown>;
    readonly accounts: ReadonlyArray<{
      readonly args: { readonly memberId: string };
      readonly result: AsyncResult.AsyncResult<MemberRewards, unknown>;
    }>;
    readonly history: AsyncResult.AsyncResult<readonly RewardReceipt[], unknown>;
  };
};

export const RewardsSettings = RewardsSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListMembers.layer,
      ListRewards.layer,
      GetMemberRewards.layer,
      ListRewardReceipts.layer,
      RefreshRewards.layer,
      RestoreRedemption.layer,
      WriteCatalog.layer,
      WriteGoal.layer,
      RedeemReward.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide([MembersApi.layer, RewardsApi.layer])),
  ),
);

const status = (h: Html.H<Message>, text: string) =>
  text === ""
    ? HiddenText(h, { element: h.p.attr("role", "status"), children: [] })
    : Text(h, { element: h.p.attr("role", "status"), children: [text] });

const note = (h: Html.H<Message>, text: string) => Text(h, { children: [text] });

const alert = (h: Html.H<Message>, message: string) =>
  Alert(h, { tone: "danger", live: true, message });

const starLabel = (count: number) => `${count} ${count === 1 ? "star" : "stars"}`;

function GoalView(h: RewardsH, goal: MemberRewards["goal"]) {
  if (goal === null) return note(h, "No goal set.");

  const { reward, starsToGo } = goal;
  const toGo = `${starLabel(starsToGo)} to go`;

  const bar =
    !reward.archived &&
    Progress(h, {
      key: "goal",
      label: "Reward goal progress",
      labelHidden: true,
      valueHidden: starsToGo === 0,
      max: reward.starCost,
      value: reward.starCost - starsToGo,
      valueText: starsToGo === 0 ? undefined : toGo,
    });

  return Stack(h, {
    children: [
      Text(h, {
        children: [
          h.strong(reward.name),
          ` · ${starLabel(reward.starCost)}`,
          reward.archived && " · Archived",
        ],
      }),
      bar,
      reward.archived
        ? note(h, "Choose an active reward or clear this goal.")
        : starsToGo === 0 && note(h, "Goal reached. Review redemption to spend stars."),
    ],
  });
}

function AccountView(h: RewardsH, model: Model) {
  const { account, members, catalog } = h.queries;
  const { memberId, goalDraft, goalBusy, goalIssue } = model;
  const active = (latest(catalog) ?? []).filter((reward) => !reward.archived);
  const selectedReward = goalDraft?.reward;
  const selected = selectedReward?.id ?? "";
  const current = settled(account);
  const currentCatalog = settled(catalog);

  const canSave =
    !goalBusy &&
    goalIssue === null &&
    goalDraft !== null &&
    goalIsCurrent(goalDraft, current, currentCatalog);

  const stale =
    current !== undefined &&
    currentCatalog !== undefined &&
    goalDraft !== null &&
    !goalIsCurrent(goalDraft, current, currentCatalog);

  const goalOptions = [
    { value: "", label: "Choose a reward" },
    ...(selected !== "" && !active.some(({ id }) => id === selected)
      ? [{ value: selected, label: "Reward unavailable" }]
      : []),
    ...active.map(({ id, name, starCost }) => ({
      value: id,
      label: `${name} · ${starLabel(starCost)}`,
    })),
  ];

  const goalField = Field(h, {
    key: "goal",
    label: "Reward goal",
    kind: "popup",
    disabled: goalBusy,
    control: (field) =>
      Select(h, {
        field,
        value: selected,
        options: goalOptions,
        onSelect: (id) => Message.PickedGoal({ id }),
      }),
  });

  const discard =
    (goalDraft !== null || goalIssue !== null) &&
    Button(h, {
      label: "Discard goal change",
      disabled: goalBusy,
      onPress: Message.ResetGoalDraft(),
    });

  return Stack(h, {
    children: [
      Row(h, {
        justify: "between",
        grow: "first",
        gap: "small",
        children: [
          (h.props.headingLevel === 3 ? h.h4 : h.h3)
            .class("rewards-heading")
            .ref(AccountHeading)
            .attr("tabindex", "-1")
            .children("Member stars and goals"),
          Button(h, {
            iconOnly: true,
            label: "Refresh rewards",
            icon: refreshCw,
            variant: "quiet",
            onPress: Message.Refreshed(),
          }),
        ],
      }),
      AsyncResult.match(members, {
        onInitial: () => status(h, "Loading members…"),
        onFailure: () => alert(h, "Couldn’t load household members."),
        onSuccess: ({ value }) => {
          if (value.length === 0)
            return note(h, "Add a household member to set goals and redeem rewards.");

          const options = value.map(({ id, name }) => ({ value: id, label: name }));

          return Field(h, {
            key: "member",
            label: "Member",
            kind: "popup",
            disabled: goalBusy || goalDraft !== null,
            control: (field) =>
              Select(h, {
                field,
                value: memberId,
                options,
                onSelect: (id) => Message.PickedMember({ id }),
              }),
          });
        },
      }),
      memberId !== null &&
        AsyncResult.match(account, {
          onInitial: () => status(h, "Loading member stars…"),
          onFailure: () => alert(h, "Couldn’t load this member’s stars and goal."),
          onSuccess: ({
            value: { memberId, memberName, memberIncarnation, balance, goal, goalVersion },
            waiting,
          }) => {
            const tiles = (
              [
                ["Earned", balance.earned],
                ["Spent", balance.spent],
                ["Available", balance.available],
                ["Shortfall", balance.shortfall],
              ] as const
            ).map(([label, count]) =>
              h.div
                .key(label)
                .class("rewards-balance")
                .children(
                  Text(h, { element: h.dt, children: [label] }),
                  Text(h, {
                    element: h.dd,
                    strong: true,
                    numbers: true,
                    children: [starLabel(count)],
                  }),
                ),
            );

            const setGoal = Button(h, {
              label: "Set goal",
              variant:
                goalDraft !== null && model.draft === null && model.archive === null
                  ? "primary"
                  : "secondary",
              disabled: !canSave,
              pending: goalBusy && goalDraft !== null,
              onPress: Message.SavedGoal(),
            });

            const clearGoal =
              (goal !== null || (goalBusy && goalDraft === null)) &&
              Button(h, {
                label: "Clear goal",
                disabled: waiting || goalBusy || goalDraft !== null || goalIssue !== null,
                pending: goalBusy && goalDraft === null,
                onPress: Message.ClearedGoal({
                  memberId,
                  incarnation: memberIncarnation,
                  goalVersion,
                }),
              });

            return Stack(h, {
              element: h.div.attr("aria-busy", waiting ? "true" : undefined),
              children: [
                Text(h, {
                  element: h.props.headingLevel === 3 ? h.h5 : h.h4,
                  strong: true,
                  children: [memberName],
                }),
                Grid(h, { element: h.dl, minColumn: "narrow", gap: "xsmall", children: tiles }),
                balance.shortfall > 0 &&
                  Text(h, {
                    tone: "warning",
                    children: ["New stars cover the shortfall before they become available."],
                  }),
                GoalView(h, goal),
                h.div
                  .ref(GoalSelect)
                  .class("rewards-goal-field")
                  .attr("tabindex", "-1")
                  .onMount(ForwardToSelect())
                  .children(goalField),
                selectedReward !== undefined &&
                  note(
                    h,
                    `Selected goal: ${selectedReward.name} · ${starLabel(selectedReward.starCost)}`,
                  ),
                Row(h, { justify: "end", gap: "small", children: [clearGoal, setGoal] }),
              ],
            });
          },
        }),
      goalBusy && status(h, "Saving goal…"),
      goalIssue !== null
        ? alert(h, goalIssue)
        : !goalBusy &&
          stale &&
          alert(
            h,
            "The member, goal or reward changed. Choose Discard goal change and select a reward again.",
          ),
      discard && Row(h, { justify: "end", children: [discard] }),
    ],
  });
}

function CatalogView(h: RewardsH, model: Model) {
  const { catalogBusy, draft, archive, catalogIssue, restored } = model;
  const rewards = settled(h.queries.catalog);
  const account = latest(h.queries.account);
  const accountReady = settled(h.queries.account) !== undefined;
  const editing = draft !== null || archive !== null || catalogBusy;
  const original = draft?.original;
  const current = original ? activeReward(rewards, original.id) : undefined;

  const editStale =
    original != null &&
    (catalogIssue !== null || (rewards !== undefined && current?.version !== original.version));

  const archiveStale =
    archive !== null &&
    rewards !== undefined &&
    activeReward(rewards, archive.id)?.version !== archive.version;

  const alreadyCreated =
    draft?.createId != null && rewards?.some(({ id }) => id === draft.createId);

  const valid =
    draft !== null &&
    Option.isSome(
      makeReward({
        id: "draft",
        name: draft.name.trim(),
        starCost: Number(draft.cost),
      }),
    );

  const add = Button(h, {
    iconOnly: true,
    label: "Add reward",
    icon: plus,
    disabled: editing || rewards === undefined,
    onPress: Message.AddedReward(),
  });

  const form = () => {
    if (draft === null) return false;

    const name = Field(h, {
      key: "name",
      label: "Reward name",
      disabled: catalogBusy,
      control: (field) =>
        Input(h, {
          field,
          ref: RewardName,
          value: draft.name,
          maxLength: 120,
          required: true,
          onInput: (value) => Message.ChangedName({ value }),
        }),
    });

    const cost = Field(h, {
      key: "cost",
      label: "Star cost",
      hint:
        draft.original !== null && draft.original.starCost > maxRewardStarCost
          ? `Current cost is ${starLabel(draft.original.starCost)}. Enter 1 to ${maxRewardStarCost} stars to save changes.`
          : undefined,
      disabled: catalogBusy,
      control: (field) =>
        NumberInput(h, {
          field,
          value: draft.cost === "" ? null : Number(draft.cost),
          min: 1,
          max: maxRewardStarCost,
          required: true,
          onChange: (value) => Message.ChangedCost({ value: value === null ? "" : String(value) }),
        }),
    });

    const useLatest = Button(h, {
      label: "Use latest version",
      disabled: catalogBusy,
      onPress: Message.ReviewedLatestReward(),
    });

    const save = Button(h, {
      label: "Save",
      accessibleLabel: "Save reward",
      variant: "primary",
      type: "submit",
      disabled:
        !valid || catalogBusy || rewards === undefined || editStale || alreadyCreated === true,
      pending: catalogBusy,
    });

    const cancel = Button(h, {
      label: "Cancel",
      disabled: catalogBusy,
      onPress: Message.CanceledCatalog(),
    });

    return Stack(h, {
      element: h.form.on("submit", Message.SubmittedReward()),
      children: [
        Text(h, {
          element: h.props.headingLevel === 3 ? h.h5 : h.h4,
          strong: true,
          children: [draft.original === null ? "Add a reward" : `Edit ${draft.original.name}`],
        }),
        name,
        cost,
        editStale &&
          (current === undefined
            ? rewards !== undefined && alert(h, "This reward is no longer active.")
            : Stack(h, {
                gap: "small",
                children: [
                  note(
                    h,
                    `Current catalog entry: ${current.name} · ${starLabel(current.starCost)}.`,
                  ),
                  note(h, "Use this version to keep your edits and review them before saving."),
                  Row(h, { justify: "end", children: [useLatest] }),
                ],
              })),
        Row(h, { justify: "between", gap: "small", children: [cancel, save] }),
      ],
    });
  };

  const archiveQuestion = () => {
    if (archive === null) return false;

    const confirm = Button(h, {
      label: "Confirm archive",
      variant: "danger",
      disabled: catalogBusy || catalogIssue !== null || archiveStale || rewards === undefined,
      pending: catalogBusy,
      onPress: Message.ArchivedReward(),
    });

    const cancel = Button(h, {
      label: "Cancel",
      disabled: catalogBusy,
      onPress: Message.CanceledCatalog(),
    });

    return Stack(h, {
      children: [
        (h.props.headingLevel === 3 ? h.h5 : h.h4)
          .class("rewards-name")
          .ref(ArchiveHeading)
          .attr("tabindex", "-1")
          .children(`Archive ${archive.name}?`),
        note(
          h,
          "This permanently retires the reward. Existing goals and receipts will still show it.",
        ),
        archiveStale && alert(h, "This reward changed. Cancel and review its current details."),
        Row(h, { justify: "between", gap: "small", children: [confirm, cancel] }),
      ],
    });
  };

  const rewardItem = (reward: Reward) => {
    const { id, name, starCost, archived } = reward;

    const toGo =
      account === undefined ? 0 : starCost - account.balance.available + account.balance.shortfall;

    const canRedeem =
      restored && model.redemption === null && accountReady && toGo <= 0 && rewards !== undefined;

    const review = Button(h, {
      id: h.id(`review-${id}`),
      label: "Review",
      accessibleLabel: "Review redemption",
      opensDialog: true,
      disabled: !canRedeem,
      onPress: Message.ReviewedRedemption({ id }),
    });

    const edit = Button(h, {
      iconOnly: true,
      label: "Edit reward",
      icon: pencil,
      disabled: editing || rewards === undefined,
      onPress: Message.EditedReward({ id }),
    });

    const retire = Button(h, {
      label: "Archive",
      accessibleLabel: "Archive reward",
      disabled: editing || rewards === undefined,
      onPress: Message.ReviewedArchive({ id }),
    });

    return Stack(h, {
      element: h.li.key(id).attr("aria-label", name),
      children: [
        Separator(h),
        Row(h, {
          grow: "first",
          justify: "end",
          children: [
            Stack(h, {
              gap: "xsmall",
              children: [
                Text(h, {
                  element: h.props.headingLevel === 3 ? h.h5 : h.h4,
                  strong: true,
                  children: [name],
                }),
                Text(h, { children: [starLabel(starCost), archived && " · Archived"] }),
                !archived &&
                  account !== undefined &&
                  toGo > 0 &&
                  Text(h, { tone: "muted", children: [`${starLabel(toGo)} more needed`] }),
              ],
            }),
            !archived && Row(h, { justify: "end", gap: "small", children: [edit, retire] }),
          ],
        }),
        !archived && review,
      ],
    });
  };

  return Stack(h, {
    children: [
      Row(h, {
        justify: "between",
        gap: "small",
        children: [
          (h.props.headingLevel === 3 ? h.h4 : h.h3)
            .class("rewards-heading")
            .ref(CatalogHeading)
            .attr("tabindex", "-1")
            .children("Reward catalog"),
          add,
        ],
      }),
      catalogBusy && status(h, "Saving catalog…"),
      catalogIssue !== null && alert(h, catalogIssue),
      alreadyCreated &&
        note(h, "A reward from this request is in the catalog. Check its current details."),
      form(),
      archiveQuestion(),
      AsyncResult.match(h.queries.catalog, {
        onInitial: () => status(h, "Loading reward catalog…"),
        onFailure: () => alert(h, "Couldn’t load the reward catalog."),
        onSuccess: ({ value }) =>
          value.length === 0
            ? note(h, "Add a reward to give household members a goal to work toward.")
            : Stack(h, {
                element: h.ul.attr("aria-label", "Reward catalog"),
                children: value.map(rewardItem),
              }),
      }),
    ],
  });
}

function HistoryView(h: RewardsH) {
  const members = latest(h.queries.members);
  const catalog = latest(h.queries.catalog);

  const accounts = new Map(
    h.queries.accounts.map(({ args, result }) => [
      args.memberId,
      latest(result)?.memberIncarnation,
    ]),
  );

  const names = new Map(members?.map(({ id, name }) => [id, name]));
  const rewards = new Map(catalog?.map((reward) => [reward.id, reward]));

  const format =
    h.props.timeZone === null
      ? null
      : DateTime.format({
          locale: h.props.locale,
          timeZone: h.props.timeZone,
          dateStyle: "medium",
          timeStyle: "short",
        });

  return Stack(h, {
    children: [
      Heading(h, {
        level: h.props.headingLevel === 3 ? 4 : 3,
        children: ["Redemption history"],
      }),
      AsyncResult.match(h.queries.history, {
        onInitial: () => status(h, "Loading redemption history…"),
        onFailure: () => alert(h, "Couldn’t load redemption history."),
        onSuccess: ({ value }) => {
          if (value.length === 0) return note(h, "No rewards redeemed yet.");

          const incarnations = new Map<string, Set<string>>();

          for (const { memberId, memberIncarnation } of value.toReversed()) {
            const known = incarnations.get(memberId) ?? new Set<string>();
            known.add(memberIncarnation);
            incarnations.set(memberId, known);
          }

          return Stack(h, {
            element: h.ol.attr("aria-label", "Redemption history"),
            children: value.map((receipt) => {
              const {
                memberId,
                memberIncarnation,
                memberName,
                rewardName,
                rewardId,
                starCost,
                redeemedAt,
                requestId,
              } = receipt;

              const currentName = names.get(memberId);
              const known = [...(incarnations.get(memberId) ?? [])];
              const currentIncarnation = accounts.get(memberId);

              const previous =
                currentIncarnation !== undefined && currentIncarnation !== memberIncarnation;

              const archived = rewards.get(rewardId)?.archived === true;
              const instant = DateTime.make(redeemedAt);

              return Stack(h, {
                element: h.li.key(requestId),
                gap: "xsmall",
                children: [
                  Separator(h),
                  Text(h, {
                    element: h.props.headingLevel === 3 ? h.h5 : h.h4,
                    strong: true,
                    children: [rewardName],
                  }),
                  Text(h, {
                    children: [
                      memberName,
                      ` · ${starLabel(starCost)}`,
                      archived && " · Archived reward",
                    ],
                  }),
                  Text(h, {
                    tone: "muted",
                    children: [
                      members !== undefined && currentName === undefined && "Former member · ",
                      previous && "Previous membership · ",
                      known.length > 1 && `Membership ${known.indexOf(memberIncarnation) + 1} · `,
                      format === null
                        ? "Time zone unavailable"
                        : h.time.attr("datetime", redeemedAt).children(
                            Option.match(instant, {
                              onNone: () => redeemedAt,
                              onSome: format,
                            }),
                          ),
                    ],
                  }),
                ],
              });
            }),
          });
        },
      }),
    ],
  });
}

function RedemptionActions(
  h: Html.H<Message>,
  redemption: NonNullable<Model["redemption"]>,
  canSpend: boolean,
  close: DialogPart<Message>,
) {
  const sending = Redemption.guards.Sending(redemption);
  const unconfirmed = Redemption.guards.Unconfirmed(redemption);
  const retrying = unconfirmed || (sending && redemption.retry);
  const confirmed = Redemption.guards.Confirmed(redemption);

  const dismiss = Button(h, {
    key: "dismiss",
    label: confirmed ? "Done" : retrying ? "Retry later" : "Cancel",
    part: close,
    disabled: sending,
  });

  if (sending) {
    const spending = Button(h, {
      label: retrying ? "Retry redemption" : "Spend stars",
      variant: "primary",
      pending: true,
    });

    return [dismiss, Stack(h, { element: h.div.key("sending"), children: [spending] })];
  }

  if (!Redemption.guards.Reviewing(redemption) && !unconfirmed) return [dismiss];

  const spend = Button(h, {
    label: unconfirmed ? "Retry redemption" : "Spend stars",
    variant: "primary",
    disabled: !unconfirmed && !canSpend,
    onPress: unconfirmed ? Message.RetriedRedemption() : Message.SpentStars(),
  });

  const guarded = Stack(h, {
    element: h.div.key(unconfirmed ? "retry" : "spend").onMount(GuardSpendPress({})),
    children: [spend],
  });

  return [dismiss, guarded];
}

function RedemptionDialog(h: RewardsH, model: Model, returnTo: string) {
  const { redemption } = model;
  const open = redemptionIsOpen(redemption);
  const confirmed = redemption !== null && Redemption.guards.Confirmed(redemption);
  const sending = redemption !== null && Redemption.guards.Sending(redemption);
  const unconfirmed = redemption !== null && Redemption.guards.Unconfirmed(redemption);
  const reviewing = redemption !== null && Redemption.guards.Reviewing(redemption);
  const title = confirmed ? "Reward redeemed" : "Redeem?";

  const review =
    redemption === null || confirmed
      ? null
      : unconfirmed
        ? redemption.pending.review
        : redemption.review;

  const canSpend =
    reviewing &&
    reviewIsCurrent(redemption.review, settled(h.queries.account), settled(h.queries.catalog));

  const checkingReview = readWaiting(h.queries.account) || readWaiting(h.queries.catalog);

  const reviewReadFailed =
    AsyncResult.isFailure(h.queries.account) || AsyncResult.isFailure(h.queries.catalog);

  const reviewStatus = checkingReview
    ? "Checking the latest balance and reward…"
    : reviewReadFailed
      ? "Couldn’t check the latest balance and reward. Cancel and refresh rewards before trying again."
      : !canSpend
        ? "The balance or reward changed. Cancel and review the latest details."
        : "";

  const failure = !unconfirmed
    ? redemption !== null && Redemption.guards.Changed(redemption)
      ? "The member, balance or reward changed. Close this review and check the latest details."
      : redemption !== null && Redemption.guards.Insufficient(redemption)
        ? `Only ${starLabel(redemption.available)} available. Close this review and check the balance.`
        : redemption !== null && Redemption.guards.Conflict(redemption)
          ? "The server reported a conflicting request. Close this review and check redemption history."
          : null
    : "Couldn’t confirm the redemption. Retrying will spend the stars if the first request didn’t go through. They won’t be spent twice.";

  const content = h.div
    .ref(RedemptionPanel)
    .class("rewards-review")
    .attrs({ tabindex: "-1", role: "group", "aria-label": title })
    .children(
      Stack(h, {
        children: [
          reviewing &&
            note(
              h,
              `Available before spending: ${starLabel(redemption.review.member.balance.available)}.`,
            ),
          sending && status(h, "Spending stars…"),
          failure !== null && alert(h, failure),
          confirmed &&
            h.div
              .class("rewards-celebration")
              .attr("role", "status")
              .children(
                h.span.attr("aria-hidden", "true").children("✦"),
                Text(h, {
                  tone: "accent",
                  children: [
                    h.strong(redemption.receipt.memberName),
                    ` redeemed ${redemption.receipt.rewardName} for ${starLabel(redemption.receipt.starCost)}.`,
                  ],
                }),
              ),
          status(
            h,
            reviewing && reviewStatus !== ""
              ? reviewStatus
              : model.confirmationPressIgnored
                ? unconfirmed
                  ? "Press Retry redemption again to resend the same request."
                  : "Press Spend stars again to confirm."
                : "",
          ),
        ],
      }),
    );

  return Dialog(h, {
    open,
    title,
    description:
      review === null
        ? undefined
        : [
            { strong: review.member.memberName },
            " · ",
            { strong: review.reward.name },
            ` · ${starLabel(review.reward.starCost)}`,
          ],
    focusTitle: true,
    triggerId: open ? returnTo : null,
    onClose: Message.ClosedRedemption(),
    children: [content],
    actions: (close) =>
      redemption === null ? [] : RedemptionActions(h, redemption, canSpend, close),
  });
}

function RewardsView(h: RewardsH, model: Model) {
  const { open, redemption, draft, archive, goalDraft, catalogBusy, goalBusy } = model;

  const panelId = h.id("member-rewards-panel");
  const toggleId = h.id("member-rewards-toggle");
  const resumeId = h.id("member-rewards-resume");
  const unconfirmed = redemption !== null && Redemption.guards.Unconfirmed(redemption);

  const finalReviewId =
    open && !unconfirmed && model.reviewTriggerId !== null
      ? activeReward(latest(h.queries.catalog), model.reviewTriggerId)?.id
      : undefined;

  const returnTo = unconfirmed
    ? resumeId
    : finalReviewId !== undefined
      ? h.id(`review-${finalReviewId}`)
      : toggleId;

  const toggle = Button(h, {
    iconOnly: true,
    key: "toggle",
    id: toggleId,
    label: "Manage rewards",
    icon: open ? chevronUp : chevronDown,
    variant: "quiet",
    expanded: open,
    controls: panelId,
    disabled: draft !== null || archive !== null || goalDraft !== null || catalogBusy || goalBusy,
    keepFocusWhenDisabled: true,
    onPress: Message.ToggledRewards(),
  });

  const resume = () => {
    const button = Button(h, {
      id: resumeId,
      label: "Resume",
      accessibleLabel: "Resume redemption",
      opensDialog: true,
      onPress: Message.ResumedRedemption(),
    });

    return Stack(h, {
      gap: "small",
      children: [
        note(h, "Check this request before starting another redemption."),
        Row(h, { justify: "end", children: [button] }),
      ],
    });
  };

  const panel = Stack(h, {
    element: h.div.attrs({ id: panelId, hidden: open ? undefined : "" }),
    gap: "xlarge",
    children: [
      open && AccountView(h, model),
      open && CatalogView(h, model),
      open && HistoryView(h),
    ],
  });

  const body = h.div
    .attr("hidden", open || unconfirmed ? undefined : "")
    .children(Stack(h, { children: [unconfirmed && resume(), panel] }));

  const card = Card(h, {
    title: "Member rewards",
    headingLevel: h.props.headingLevel,
    action: toggle,
    children: [body],
  });

  return h.div.class("settings-card").children(card, RedemptionDialog(h, model, returnTo));
}
