import { readWaiting } from "#queries/retry-failed-read";
import { SectionHeader } from "#components/section-header";
import { ListMembers } from "#queries/list-members";
import { GetMemberRewards, ListRewardReceipts, ListRewards } from "#queries/rewards";
import type { Member } from "@fridgedoor/domain/members";
import {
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
import { Dialog } from "effect/ui/kit";
import { MembersApi, RewardsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { guardConfirmationPress } from "#components/confirmation-press";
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
  Sending: { review: Review },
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

const GoalSelect = Html.ref("RewardGoalSelect", "select");

const RedemptionHeading = Html.ref("ConfirmRedemptionHeading", "h2");

function readPending() {
  try {
    return Option.getOrNull(
      Schema.decodeUnknownOption(PendingJson)(window.sessionStorage.getItem(pendingKey)),
    );
  } catch {
    return null;
  }
}

/** Keep the request in the live model when the browser blocks session storage. */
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

const GuardSpendPress = Mount.makeStream("GuardSpendPress", {}, (button: HTMLButtonElement) =>
  Stream.callback<Message>((queue) =>
    Effect.callback<never>((_, signal) => {
      guardConfirmationPress(
        button,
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
  wall: Schema.Boolean,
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
          cost: String(reward.starCost),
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
        redemption: Redemption.Sending({ review }),
        confirmationPressIgnored: false,
      }).run(
        RedeemReward.make({ review, original: null }),
        HtmlCommand.focus(RedemptionHeading, () => Component.noop),
      );
    },
    RetriedRedemption: ($) => {
      const { redemption } = $.model;

      if (redemption === null || !Redemption.guards.Unconfirmed(redemption) || redemption.deferred)
        return $.model;

      const { review, payload } = redemption.pending;

      return $.evolve({
        redemption: Redemption.Sending({ review }),
        confirmationPressIgnored: false,
      }).run(
        RedeemReward.make({ review, original: payload }),
        HtmlCommand.focus(RedemptionHeading, () => Component.noop),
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
        HtmlCommand.focus(RedemptionHeading, () => Component.noop),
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

const ariaDisabled = (disabled: boolean) => (disabled ? "true" : undefined);

const button = (h: Html.H<Message>, label: string, message: Message, disabled = false) =>
  h.button
    .class("editor-button")
    .attrs({ type: "button", "aria-disabled": ariaDisabled(disabled) })
    .on("click", message)
    .children(label);

const status = (h: Html.H<Message>, text: string) => h.p.attr("role", "status").children(text);

const alert = (h: Html.H<Message>, text: string) => h.p.attr("role", "alert").children(text);

const starLabel = (count: number) => `${count} ${count === 1 ? "star" : "stars"}`;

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

  return h.div.class("rewards-area").children(
    h.h3.ref(AccountHeading).attr("tabindex", "-1").children("Member stars and goals"),
    AsyncResult.match(members, {
      onInitial: () => status(h, "Loading members…"),
      onFailure: () => alert(h, "Couldn’t load household members."),
      onSuccess: ({ value }) =>
        value.length === 0
          ? h.p("Add a household member to set goals and redeem rewards.")
          : h.label.class("editor-field").children(
              "Member",
              h.select
                .value(memberId ?? "")
                .disabled(goalBusy || goalDraft !== null)
                .on("change", ({ value }) => Message.PickedMember({ id: value }))
                .children(
                  value.map(({ id, name }) => h.option.key(id).attr("value", id).children(name)),
                ),
            ),
    }),
    memberId !== null &&
      AsyncResult.match(account, {
        onInitial: () => status(h, "Loading member stars…"),
        onFailure: () => alert(h, "Couldn’t load this member’s stars and goal."),
        onSuccess: ({
          value: { memberId, memberName, memberIncarnation, balance, goal, goalVersion },
          waiting,
        }) =>
          h.div
            .class("rewards-account")
            .attr("aria-busy", waiting ? "true" : undefined)
            .children(
              h.h4(memberName),
              h.dl.class("rewards-balance").children(
                (
                  [
                    ["Earned", balance.earned],
                    ["Spent", balance.spent],
                    ["Available", balance.available],
                    ["Shortfall", balance.shortfall],
                  ] as const
                ).map(([label, count]) =>
                  h.div.key(label).children(h.dt(label), h.dd(starLabel(count))),
                ),
              ),
              balance.shortfall > 0 &&
                h.p
                  .class("rewards-warning")
                  .children("New stars cover the shortfall before they become available."),
              goal === null
                ? h.p("No goal set.")
                : h.div.class("rewards-goal-progress").children(
                    h.p(
                      h.strong(goal.reward.name),
                      ` · ${starLabel(goal.reward.starCost)}`,
                      goal.reward.archived && " · Archived",
                    ),
                    !goal.reward.archived &&
                      h.progress
                        .attrs({
                          "aria-label": "Reward goal progress",
                          max: String(goal.reward.starCost),
                          value: String(Math.max(0, goal.reward.starCost - goal.starsToGo)),
                        })
                        .children(
                          goal.starsToGo === 0
                            ? "Goal reached"
                            : `${starLabel(goal.starsToGo)} to go`,
                        ),
                    h.p(
                      goal.reward.archived
                        ? "Choose an active reward or clear this goal."
                        : goal.starsToGo === 0
                          ? "Goal reached. Review redemption to spend stars."
                          : `${starLabel(goal.starsToGo)} to go`,
                    ),
                  ),
              h.label.class("editor-field").children(
                "Reward goal",
                h.select
                  .ref(GoalSelect)
                  .value(selected)
                  .disabled(goalBusy)
                  .on("change", ({ value }) => Message.PickedGoal({ id: value }))
                  .children(
                    h.option.attr("value", "").children("Choose a reward"),
                    selected !== "" &&
                      !active.some(({ id }) => id === selected) &&
                      h.option.attr("value", selected).children("Reward unavailable"),
                    active.map(({ id, name, starCost }) =>
                      h.option
                        .key(id)
                        .attr("value", id)
                        .children(`${name} · ${starLabel(starCost)}`),
                    ),
                  ),
              ),
              selectedReward !== undefined &&
                h.p(
                  `Selected goal: ${selectedReward.name} · ${starLabel(selectedReward.starCost)}`,
                ),
              h.div.class("rewards-actions").children(
                button(h, "Set goal", Message.SavedGoal(), !canSave).class("editor-primary"),
                (goal !== null || (goalBusy && goalDraft === null)) &&
                  button(
                    h,
                    "Clear goal",
                    Message.ClearedGoal({
                      memberId,
                      incarnation: memberIncarnation,
                      goalVersion,
                    }),
                    waiting || goalBusy || goalDraft !== null || goalIssue !== null,
                  ),
              ),
            ),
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
    (goalDraft !== null || goalIssue !== null) &&
      button(h, "Discard goal change", Message.ResetGoalDraft(), goalBusy),
  );
}

function CatalogView(
  h: RewardsH,
  model: Model,
  finalReviewId: string | undefined,
  finalFocus: (element: ReturnType<typeof button>) => ReturnType<typeof button>,
) {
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

  return h.div.class("rewards-area").children(
    h.div
      .class("rewards-actions")
      .children(
        h.h3.ref(CatalogHeading).attr("tabindex", "-1").children("Reward catalog"),
        button(h, "Add reward", Message.AddedReward(), editing || rewards === undefined).class(
          "editor-primary",
        ),
      ),
    catalogBusy && status(h, "Saving catalog…"),
    catalogIssue !== null && alert(h, catalogIssue),
    alreadyCreated &&
      h.p("A reward from this request is in the catalog. Check its current details."),
    draft !== null &&
      h.form
        .class("rewards-card")
        .on("submit", Message.SubmittedReward())
        .children(
          h.h4(draft.original === null ? "Add a reward" : `Edit ${draft.original.name}`),
          h.div.class("editor-grid").children(
            h.label.class("editor-field").children(
              "Reward name",
              h.input
                .ref(RewardName)
                .attrs({ required: "", maxlength: "120" })
                .value(draft.name)
                .disabled(catalogBusy)
                .on("input", ({ value }) => Message.ChangedName({ value })),
            ),
            h.label.class("editor-field").children(
              "Star cost",
              h.input
                .attrs({ required: "", type: "number", min: "1", max: "2147483647", step: "1" })
                .value(draft.cost)
                .disabled(catalogBusy)
                .on("input", ({ value }) => Message.ChangedCost({ value })),
            ),
          ),
          editStale &&
            (current === undefined
              ? rewards !== undefined && alert(h, "This reward is no longer active.")
              : h.div
                  .class("rewards-card")
                  .children(
                    h.p(`Current catalog entry: ${current.name} · ${starLabel(current.starCost)}.`),
                    h.p("Use this version to keep your edits and review them before saving."),
                    button(h, "Use latest version", Message.ReviewedLatestReward(), catalogBusy),
                  )),
          h.div.class("rewards-actions").children(
            h.button
              .class("editor-button editor-primary")
              .attr("type", "submit")
              .attr(
                "aria-disabled",
                ariaDisabled(
                  !valid ||
                    catalogBusy ||
                    rewards === undefined ||
                    editStale ||
                    alreadyCreated === true,
                ),
              )
              .children("Save reward"),
            button(h, "Cancel", Message.CanceledCatalog(), catalogBusy),
          ),
        ),
    archive !== null &&
      h.div
        .class("rewards-card")
        .children(
          h.h4.ref(ArchiveHeading).attr("tabindex", "-1").children(`Archive ${archive.name}?`),
          h.p(
            "This permanently retires the reward. Existing goals and receipts will still show it.",
          ),
          archiveStale && alert(h, "This reward changed. Cancel and review its current details."),
          h.div
            .class("rewards-actions")
            .children(
              button(
                h,
                "Confirm archive",
                Message.ArchivedReward(),
                catalogBusy || catalogIssue !== null || archiveStale || rewards === undefined,
              ),
              button(h, "Cancel", Message.CanceledCatalog(), catalogBusy),
            ),
        ),
    AsyncResult.match(h.queries.catalog, {
      onInitial: () => status(h, "Loading reward catalog…"),
      onFailure: () => alert(h, "Couldn’t load the reward catalog."),
      onSuccess: ({ value }) =>
        value.length === 0
          ? h.p("Add a reward to give household members a goal to work toward.")
          : h.ul
              .class("rewards-list")
              .attr("aria-label", "Reward catalog")
              .children(
                value.map((reward) => {
                  const { id, name, starCost, archived } = reward;

                  const toGo =
                    account === undefined
                      ? 0
                      : starCost - account.balance.available + account.balance.shortfall;

                  const canRedeem =
                    restored &&
                    model.redemption === null &&
                    accountReady &&
                    toGo <= 0 &&
                    rewards !== undefined;

                  const review = button(
                    h,
                    "Review redemption",
                    Message.ReviewedRedemption({ id }),
                    !canRedeem,
                  )
                    .class("editor-primary")
                    .attr("aria-haspopup", "dialog");

                  return h.li
                    .key(id)
                    .class("rewards-card")
                    .attr("aria-label", name)
                    .children(
                      h.h4(name),
                      h.p(starLabel(starCost), archived && " · Archived"),
                      !archived &&
                        account !== undefined &&
                        toGo > 0 &&
                        h.p.class("rewards-muted").children(`${starLabel(toGo)} more needed`),
                      !archived &&
                        h.div
                          .class("rewards-actions")
                          .children(
                            finalReviewId === id ? finalFocus(review) : review,
                            button(
                              h,
                              "Edit reward",
                              Message.EditedReward({ id }),
                              editing || rewards === undefined,
                            ),
                            button(
                              h,
                              "Archive reward",
                              Message.ReviewedArchive({ id }),
                              editing || rewards === undefined,
                            ),
                          ),
                    );
                }),
              ),
    }),
  );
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

  return h.div.class("rewards-area").children(
    h.h3("Redemption history"),
    AsyncResult.match(h.queries.history, {
      onInitial: () => status(h, "Loading redemption history…"),
      onFailure: () => alert(h, "Couldn’t load redemption history."),
      onSuccess: ({ value }) => {
        if (value.length === 0) return h.p("No rewards redeemed yet.");

        const incarnations = new Map<string, Set<string>>();

        for (const { memberId, memberIncarnation } of value.toReversed()) {
          const known = incarnations.get(memberId) ?? new Set<string>();
          known.add(memberIncarnation);
          incarnations.set(memberId, known);
        }

        return h.ol
          .class("rewards-list")
          .attr("aria-label", "Redemption history")
          .children(
            value.map((receipt) => {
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

              return h.li
                .key(requestId)
                .class("rewards-card")
                .children(
                  h.h4(rewardName),
                  h.p(memberName, ` · ${starLabel(starCost)}`, archived && " · Archived reward"),
                  h.p.class("rewards-muted").children(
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
                  ),
                );
            }),
          );
      },
    }),
  );
}

function RewardsView(h: RewardsH, model: Model) {
  const { open, redemption, draft, archive, goalDraft, catalogBusy, goalBusy } = model;

  const headingId = h.id("member-rewards");
  const panelId = h.id("member-rewards-panel");
  const wall = h.props.wall ? "wall" : undefined;
  const confirmed = redemption !== null && Redemption.guards.Confirmed(redemption);
  const sending = redemption !== null && Redemption.guards.Sending(redemption);
  const unconfirmed = redemption !== null && Redemption.guards.Unconfirmed(redemption);
  const reviewing = redemption !== null && Redemption.guards.Reviewing(redemption);

  const finalReviewId =
    open && !unconfirmed && model.reviewTriggerId !== null
      ? activeReward(latest(h.queries.catalog), model.reviewTriggerId)?.id
      : undefined;

  const panelToggle = button(
    h,
    open ? "Hide rewards" : "Manage rewards",
    Message.ToggledRewards(),
    draft !== null || archive !== null || goalDraft !== null || catalogBusy || goalBusy,
  ).attrs({ "aria-expanded": open ? "true" : "false", "aria-controls": panelId });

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

  return h.section
    .class("settings-panel rewards-settings")
    .attrs({ "aria-labelledby": headingId, "data-density": wall })
    .children(
      Dialog(h, {
        props: { open: redemptionIsOpen(redemption), disablePointerDismissal: true },
        onEmit: {
          RequestedOpen: () => undefined,
          RequestedClose: () => Message.ClosedRedemption(),
          Settled: () => undefined,
        },
        view: (dialog) =>
          h.div.class("rewards-layout").children(
            SectionHeader(h, {
              title: "Member rewards",
              headingId,
              level: 2,
              action:
                unconfirmed || finalReviewId !== undefined
                  ? panelToggle
                  : dialog.finalFocus(panelToggle),
            }),
            unconfirmed &&
              h.div
                .class("rewards-actions")
                .children(
                  dialog.finalFocus(
                    button(h, "Resume redemption", Message.ResumedRedemption()).attr(
                      "aria-haspopup",
                      "dialog",
                    ),
                  ),
                  h.p("Check this request before starting another redemption."),
                ),
            h.div
              .class("rewards-layout")
              .attrs({ id: panelId, hidden: open ? undefined : "" })
              .children(
                open && AccountView(h, model),
                open && CatalogView(h, model, finalReviewId, dialog.finalFocus),
                open && HistoryView(h),
                open &&
                  h.div
                    .class("rewards-actions")
                    .children(button(h, "Refresh rewards", Message.Refreshed())),
              ),
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("editor-backdrop")),
              dialog.viewport(h.div.class("editor-viewport")).children(
                dialog
                  .popup(h.div.class("editor-panel rewards-confirm"))
                  .attr("data-density", wall)
                  .children(
                    dialog
                      .initialFocus(
                        dialog.title(h.h2.ref(RedemptionHeading).attr("tabindex", "-1")),
                      )
                      .children(confirmed ? "Reward redeemed" : "Confirm redemption"),
                    review !== null &&
                      dialog
                        .description(h.p)
                        .children(
                          h.strong(review.member.memberName),
                          " · ",
                          h.strong(review.reward.name),
                          ` · ${starLabel(review.reward.starCost)}`,
                        ),
                    reviewing &&
                      h.p(
                        `Available before spending: ${starLabel(redemption.review.member.balance.available)}.`,
                      ),
                    sending && status(h, "Spending stars…"),
                    unconfirmed &&
                      alert(
                        h,
                        "Couldn’t confirm the redemption. Retrying will spend the stars if the first request didn’t go through. They won’t be spent twice.",
                      ),
                    redemption !== null &&
                      Redemption.guards.Changed(redemption) &&
                      alert(
                        h,
                        "The member, balance or reward changed. Close this review and check the latest details.",
                      ),
                    redemption !== null &&
                      Redemption.guards.Insufficient(redemption) &&
                      alert(
                        h,
                        `Only ${starLabel(redemption.available)} available. Close this review and check the balance.`,
                      ),
                    redemption !== null &&
                      Redemption.guards.Conflict(redemption) &&
                      alert(
                        h,
                        "The server reported a conflicting request. Close this review and check redemption history.",
                      ),
                    confirmed &&
                      h.div
                        .class("rewards-celebration")
                        .attr("role", "status")
                        .children(
                          h.span.attr("aria-hidden", "true").children("✦"),
                          h.p(
                            h.strong(redemption.receipt.memberName),
                            ` redeemed ${redemption.receipt.rewardName} for ${starLabel(redemption.receipt.starCost)}.`,
                          ),
                        ),
                    h.div
                      .class("rewards-actions")
                      .children(
                        !sending &&
                          dialog
                            .close(h.button.class("editor-button"))
                            .children(confirmed ? "Done" : unconfirmed ? "Retry later" : "Cancel"),
                        reviewing &&
                          button(h, "Spend stars", Message.SpentStars(), !canSpend)
                            .key("spend")
                            .class("editor-primary")
                            .onMount(GuardSpendPress({})),
                        unconfirmed &&
                          button(h, "Retry redemption", Message.RetriedRedemption())
                            .key("retry")
                            .class("editor-primary")
                            .onMount(GuardSpendPress({})),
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
                  ),
              ),
            ),
          ),
      }),
    );
}
