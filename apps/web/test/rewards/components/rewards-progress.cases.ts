import { GetMemberRewards } from "#rewards/queries/get-member-rewards";
import { ListRewards } from "#rewards/queries/list-rewards";
import { type RewardsReadFailed } from "#rewards/queries/reward-read";
import type { MemberRewards, Reward } from "@fridgedoor/domain/rewards";
import { Effect, Layer, Stream } from "effect";
import { Case } from "effect/ui/testing";
import {
  RefreshRewardsProgress,
  RewardsProgressNoDeps,
} from "#rewards/components/rewards-progress";
import { HouseholdConnection } from "#household-changes/services/household-changes";

export const longReward: Reward = {
  id: "campout",
  name: "A backyard campout with stargazing, toasted marshmallows and breakfast pancakes",
  starCost: 5,
  version: "campout-1",
  archived: false,
};

export const retiredReward: Reward = {
  id: "skating",
  name: "Ice skating",
  starCost: 4,
  version: "skating-1",
  archived: true,
};

export const progressAccount: MemberRewards = {
  memberId: "ada",
  memberName: "Ada",
  memberIncarnation: "ada-current",
  goalVersion: "goal-1",
  balance: { earned: 4, spent: 2, available: 2, shortfall: 0, version: "balance-1" },
  goal: { reward: longReward, starsToGo: 3 },
};

export const reachedAccount: MemberRewards = {
  ...progressAccount,
  balance: { earned: 7, spent: 2, available: 5, shortfall: 0, version: "balance-2" },
  goal: { reward: longReward, starsToGo: 0 },
};

export const rewardsProgressReads = (
  readAccount: (args: { memberId: string }) => Effect.Effect<MemberRewards, RewardsReadFailed>,
  changes: Stream.Stream<"ready" | "changed" | "disconnected"> = Stream.never,
  readCatalog: () => Effect.Effect<ReadonlyArray<Reward>, RewardsReadFailed> = () =>
    Effect.succeed([longReward, retiredReward]),
) =>
  Layer.mergeAll(
    RefreshRewardsProgress.layer,
    GetMemberRewards.toLayer(readAccount),
    ListRewards.toLayer(readCatalog),
    Layer.succeed(HouseholdConnection, changes),
  );

export const RewardsProgressCases = Case.make(RewardsProgressNoDeps, {
  defaults: {
    props: { memberId: progressAccount.memberId, mode: "routine" },
    layer: rewardsProgressReads(() => Effect.succeed(progressAccount)),
  },
});
