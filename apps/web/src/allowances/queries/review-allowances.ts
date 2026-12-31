import { AllowanceAccount, AllowanceCandidate } from "@fridgedoor/domain/allowances";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { AllowancesApi } from "#api/services/api";
import { permanentReadError, retryFailedRead } from "#api/queries/retry-failed-read";
import { AllowancesReadFailed } from "./allowance-read.ts";

export class ReviewAllowances extends Query.Service<ReviewAllowances>()("allowances/Review", {
  args: { memberId: Id },
  success: Schema.Struct({
    account: AllowanceAccount,
    candidates: Schema.Array(AllowanceCandidate),
  }),
  error: AllowancesReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
  idleTimeToLive: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AllowancesApi,
      ({ allowances }) =>
        (params) =>
          allowances.review({ params }).pipe(
            Effect.timeout("8 seconds"),
            Effect.mapError(
              (error) => new AllowancesReadFailed({ permanent: permanentReadError(error) }),
            ),
          ),
    ),
  );
}
