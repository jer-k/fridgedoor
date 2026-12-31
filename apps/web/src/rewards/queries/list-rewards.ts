import { Reward } from "@fridgedoor/domain/rewards";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { RewardsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { RewardsReadFailed, readFailed } from "./reward-read.ts";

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
