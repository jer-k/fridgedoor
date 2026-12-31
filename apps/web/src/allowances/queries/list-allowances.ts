import { AllowanceAccount, AllowanceChore } from "@fridgedoor/domain/allowances";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { AllowancesApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { AllowancesReadFailed, read } from "./allowance-read.ts";

export class ListAllowances extends Query.Service<ListAllowances>()("allowances/List", {
  success: Schema.Struct({
    accounts: Schema.Array(AllowanceAccount),
    chores: Schema.Array(AllowanceChore),
  }),
  error: AllowancesReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AllowancesApi,
      ({ allowances }) =>
        () =>
          read(allowances.list()),
    ),
  );
}
