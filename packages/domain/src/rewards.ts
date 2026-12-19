import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, DatabaseUnavailable, Id, NotFound, Version } from "./shared.ts";

const name = Schema.Trimmed.check(Schema.isBetweenLength(1, 120));

const starCost = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2147483647 }));

const starCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const requestId = Schema.String.check(Schema.isUUID(), Schema.isLowercased());

const rewardDetails = { name, starCost };

/** A household reward with its current price, availability and revision. */
export const Reward = Schema.Struct({
  id: Id,
  ...rewardDetails,
  archived: Schema.Boolean,
  version: Version,
});

/** Decoded catalog entry. Archived entries retain their IDs. */
export type Reward = typeof Reward.Type;

/** A new reward with a client-generated ID. */
export const RewardCreate = Schema.Struct({ id: Id, ...rewardDetails });

/** Replacement name and cost, guarded by the last-read reward version. */
export const RewardUpdate = Schema.Struct({ ...rewardDetails, version: Version });

/** Live credits and recorded spending for a single member incarnation. */
export const RewardBalance = Schema.Struct({
  earned: starCount,
  spent: starCount,
  available: starCount,
  shortfall: starCount,
  version: Version,
});

/** Decoded member balance, including its review version. */
export type RewardBalance = typeof RewardBalance.Type;

/** Progress toward the member's selected reward at its current price. */
export const RewardGoal = Schema.Struct({
  reward: Reward,
  starsToGo: starCount,
});

/** A current member's balance and optional goal. */
export const MemberRewards = Schema.Struct({
  memberId: Id,
  memberName: Schema.String,
  memberIncarnation: Version,
  balance: RewardBalance,
  goal: Schema.NullOr(RewardGoal),
  goalVersion: Version,
});

/** Decoded reward account for the current member incarnation. */
export type MemberRewards = typeof MemberRewards.Type;

/** Select a reviewed reward or clear the goal, using the last-read goal revision. */
export const RewardGoalWrite = Schema.Struct({
  goalVersion: Version,
  reward: Schema.NullOr(Schema.Struct({ id: Id, version: Version })),
});

/** Decoded guarded goal selection. */
export type RewardGoalWrite = typeof RewardGoalWrite.Type;

/** Confirmation of the exact reward and balance reviewed for a member. */
export const RewardRedemption = Schema.Struct({
  requestId,
  memberId: Id,
  rewardId: Id,
  rewardVersion: Version,
  balanceVersion: Version,
  confirmed: Schema.Literal(true),
});

/** Decoded confirmed redemption request. */
export type RewardRedemption = typeof RewardRedemption.Type;

/** Durable receipt with purchase-time snapshots and the balance immediately after spending. */
export const RewardReceipt = Schema.Struct({
  requestId,
  memberId: Id,
  memberName: Schema.String,
  memberIncarnation: Version,
  rewardId: Id,
  rewardName: name,
  starCost,
  redeemedAt: Schema.String,
  balance: RewardBalance,
});

/** Decoded durable receipt. */
export type RewardReceipt = typeof RewardReceipt.Type;

/** The reviewed member balance or reward has changed or is no longer available. */
export class RewardReviewChanged extends Schema.TaggedError<
  RewardReviewChanged,
  { readonly brand: unique symbol }
>()("RewardReviewChanged", { memberId: Id, rewardId: Id }) {}

/** The current reviewed balance cannot cover the reward cost. */
export class InsufficientRewardStars extends Schema.TaggedError<
  InsufficientRewardStars,
  { readonly brand: unique symbol }
>()("InsufficientRewardStars", { memberId: Id, rewardId: Id, available: starCount, starCost }) {}

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

const notFound = NotFound.pipe(HttpApiSchema.status(404));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const changed = RewardReviewChanged.pipe(HttpApiSchema.status(409));

/** Catalog, individual goals and confirmed spending of explicit task stars. */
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
