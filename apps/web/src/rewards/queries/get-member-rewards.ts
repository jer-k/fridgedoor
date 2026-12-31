import { MemberRewards } from "@fridgedoor/domain/rewards";
import { Id } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { RewardsApi } from "#api/services/api";
import {
  permanentReadError,
  readFailureKind,
  retryFailedRead,
} from "#api/queries/retry-failed-read";
import { RewardsReadFailed } from "./reward-read.ts";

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
