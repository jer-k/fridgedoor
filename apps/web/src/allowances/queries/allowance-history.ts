import { AllowanceEntry } from "@fridgedoor/domain/allowances";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { AllowancesApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { AllowancesReadFailed, read } from "./allowance-read.ts";

export class AllowanceHistory extends Query.Service<AllowanceHistory>()("allowances/History", {
  success: Schema.Struct({ entries: Schema.Array(AllowanceEntry) }),
  error: AllowancesReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AllowancesApi,
      ({ allowances }) =>
        () =>
          read(allowances.history({ query: {} })),
    ),
  );
}
