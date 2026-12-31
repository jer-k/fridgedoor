import { Countdown } from "@fridgedoor/domain/countdowns";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { CountdownsApi } from "#api/services/api";
import {
  readFailureKind,
  readFailureKindFields,
  retryFailedRead,
} from "#api/queries/retry-failed-read";

export class CountdownsReadFailed extends Schema.TaggedError<
  CountdownsReadFailed,
  { readonly brand: unique symbol }
>()("CountdownsReadFailed", readFailureKindFields) {}

export class ListCountdowns extends Query.Service<ListCountdowns>()("countdowns/ListCountdowns", {
  success: Schema.Array(Countdown),
  error: CountdownsReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CountdownsApi,
      (api) => () =>
        api.countdowns.list().pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError((error) => new CountdownsReadFailed(readFailureKind(error))),
        ),
    ),
  );
}
