import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, DatabaseUnavailable, Id, NotFound, Version } from "./shared.ts";

const name = Schema.Trimmed.check(Schema.isBetweenLength(1, 120));

export const maxRewardStarCost = 999;

/** Older catalog entries and receipt snapshots retain their original prices. */
const storedStarCost = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 }));

const starCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const requestId = Schema.String.check(Schema.isUUID(), Schema.isLowercased());

const rewardDetails = {
  name,
  starCost: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: maxRewardStarCost })),
};

export const Reward = Schema.Struct({
  id: Id,
  name,
  starCost: storedStarCost,
  archived: Schema.Boolean,
  version: Version,
});

/** Decoded catalog entry. Archived entries retain their IDs. */
export type Reward = typeof Reward.Type;

export const RewardCreate = Schema.Struct({ id: Id, ...rewardDetails });

export const RewardUpdate = Schema.Struct({ ...rewardDetails, version: Version });

export const RewardBalance = Schema.Struct({
  earned: starCount,
  spent: starCount,
  available: starCount,
  shortfall: starCount,
  version: Version,
});

export type RewardBalance = typeof RewardBalance.Type;

export const RewardGoal = Schema.Struct({
  reward: Reward,
  starsToGo: starCount,
});

export const MemberRewards = Schema.Struct({
  memberId: Id,
  memberName: Schema.String,
  memberIncarnation: Version,
  balance: RewardBalance,
  goal: Schema.NullOr(RewardGoal),
  goalVersion: Version,
});

export type MemberRewards = typeof MemberRewards.Type;

/** Select a reviewed reward or clear the goal, using the last-read goal revision. */
export const RewardGoalWrite = Schema.Struct({
  goalVersion: Version,
  reward: Schema.NullOr(Schema.Struct({ id: Id, version: Version })),
});

export type RewardGoalWrite = typeof RewardGoalWrite.Type;

export const RewardRedemption = Schema.Struct({
  requestId,
  memberId: Id,
  rewardId: Id,
  rewardVersion: Version,
  balanceVersion: Version,
  confirmed: Schema.Literal(true),
});

export type RewardRedemption = typeof RewardRedemption.Type;

/** Durable receipt with purchase-time snapshots and the balance immediately after spending. */
export const RewardReceipt = Schema.Struct({
  requestId,
  memberId: Id,
  memberName: Schema.String,
  memberIncarnation: Version,
  rewardId: Id,
  rewardName: name,
  starCost: storedStarCost,
  redeemedAt: Schema.String,
  balance: RewardBalance,
});

export type RewardReceipt = typeof RewardReceipt.Type;

export class RewardReviewChanged extends Schema.TaggedError<
  RewardReviewChanged,
  { readonly brand: unique symbol }
>()("RewardReviewChanged", { memberId: Id, rewardId: Id }) {}

export class InsufficientRewardStars extends Schema.TaggedError<
  InsufficientRewardStars,
  { readonly brand: unique symbol }
>()("InsufficientRewardStars", {
  memberId: Id,
  rewardId: Id,
  available: starCount,
  starCost: storedStarCost,
}) {}

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

const notFound = NotFound.pipe(HttpApiSchema.status(404));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const changed = RewardReviewChanged.pipe(HttpApiSchema.status(409));

export class RewardsGroup extends HttpApiGroup.make("rewards").add(
  HttpApiEndpoint.get("list", "/api/rewards", {
    success: Schema.Array(Reward),
    error: unavailable,
  }),
  HttpApiEndpoint.post("create", "/api/rewards", {
    payload: RewardCreate,
    success: Reward.pipe(HttpApiSchema.status(201)),
    error: [conflict, unavailable],
  }),
  HttpApiEndpoint.put("update", "/api/rewards/:rewardId", {
    params: { rewardId: Id },
    payload: RewardUpdate,
    success: Reward,
    error: [notFound, conflict, unavailable],
  }),
  HttpApiEndpoint.put("archive", "/api/rewards/:rewardId/archive", {
    params: { rewardId: Id },
    payload: Schema.Struct({ version: Version }),
    success: Reward,
    error: [notFound, conflict, unavailable],
  }),
  HttpApiEndpoint.get("getMember", "/api/member-rewards/:memberId", {
    params: { memberId: Id },
    success: MemberRewards,
    error: [notFound, unavailable],
  }),
  HttpApiEndpoint.put("setGoal", "/api/member-rewards/:memberId/goal", {
    params: { memberId: Id },
    payload: RewardGoalWrite,
    success: MemberRewards,
    error: [notFound, conflict, changed, unavailable],
  }),
  HttpApiEndpoint.get("history", "/api/reward-redemptions", {
    query: Schema.Struct({ memberId: Schema.optionalKey(Id) }),
    success: Schema.Array(RewardReceipt),
    error: unavailable,
  }),
  HttpApiEndpoint.post("redeem", "/api/reward-redemptions", {
    payload: RewardRedemption,
    success: RewardReceipt,
    error: [
      conflict,
      changed,
      InsufficientRewardStars.pipe(HttpApiSchema.status(409)),
      unavailable,
    ],
  }),
) {}
