import {
  AllowanceAccount,
  AllowanceCandidate,
  AllowanceChore,
  AllowanceEntry,
} from "@fridgedoor/domain/allowances";
import { Id } from "@fridgedoor/domain/shared";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { AllowancesApi } from "../services/api.ts";

export class AllowancesReadFailed extends Schema.TaggedError<
  AllowancesReadFailed,
  { readonly brand: unique symbol }
>()("AllowancesReadFailed", {}) {}

const read = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.timeout("8 seconds"),
    Effect.mapError(() => new AllowancesReadFailed()),
  );

export class ListAllowances extends Query.Service<ListAllowances>()("allowances/List", {
  success: Schema.Struct({
    accounts: Schema.Array(AllowanceAccount),
    chores: Schema.Array(AllowanceChore),
  }),
  error: AllowancesReadFailed,
  staleTime: 0,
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

export class ReviewAllowances extends Query.Service<ReviewAllowances>()("allowances/Review", {
  args: { memberId: Id },
  success: Schema.Struct({
    account: AllowanceAccount,
    candidates: Schema.Array(AllowanceCandidate),
  }),
  error: AllowancesReadFailed,
  staleTime: 0,
  idleTimeToLive: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AllowancesApi,
      ({ allowances }) =>
        (params) =>
          read(allowances.review({ params })),
    ),
  );
}

export class AllowanceHistory extends Query.Service<AllowanceHistory>()("allowances/History", {
  success: Schema.Struct({ entries: Schema.Array(AllowanceEntry) }),
  error: AllowancesReadFailed,
  staleTime: 0,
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
