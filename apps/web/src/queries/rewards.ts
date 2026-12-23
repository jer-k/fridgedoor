import { MemberRewards, Reward, RewardReceipt } from "@fridgedoor/domain/rewards";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { RewardsApi } from "../services/api.ts";
import {
  permanentReadError,
  readFailureKind,
  readFailureKindFields,
  retryFailedRead,
} from "./retry-failed-read.ts";

export class RewardsReadFailed extends Schema.TaggedError<
  RewardsReadFailed,
  { readonly brand: unique symbol }
>()("RewardsReadFailed", {
  ...readFailureKindFields,
  permanent: Schema.optionalKey(Schema.Boolean),
}) {}

const readFailed = (error: { readonly _tag: string }) =>
  new RewardsReadFailed(readFailureKind(error));

export class ListRewards extends Query.Service<ListRewards>()("household/ListRewards", {
  success: Schema.Array(Reward),
  error: RewardsReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      RewardsApi,
      ({ rewards }) =>
        () =>
          rewards.list().pipe(Effect.timeout("8 seconds"), Effect.mapError(readFailed)),
    ),
  );
}

/** Release the last reading when unwatched so a reopened routine starts with a fresh goal. */
export class GetMemberRewards extends Query.Service<GetMemberRewards>()(
  "household/GetMemberRewards",
  {
    args: { memberId: Id },
    success: MemberRewards,
    error: RewardsReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
    idleTimeToLive: 0,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      RewardsApi,
      ({ rewards }) =>
        (params) =>
          rewards.getMember({ params }).pipe(
            Effect.timeout("8 seconds"),
            Effect.mapError(
              (error) =>
                new RewardsReadFailed({
                  ...readFailureKind(error),
                  permanent: permanentReadError(error),
                }),
            ),
          ),
    ),
  );
}

export class ListRewardReceipts extends Query.Service<ListRewardReceipts>()(
  "household/ListRewardReceipts",
  {
    success: Schema.Array(RewardReceipt),
    error: RewardsReadFailed,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      RewardsApi,
      ({ rewards }) =>
        () =>
          rewards
            .history({ query: {} })
            .pipe(Effect.timeout("8 seconds"), Effect.mapError(readFailed)),
    ),
  );
}
