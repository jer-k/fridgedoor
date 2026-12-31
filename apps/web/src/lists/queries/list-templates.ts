import { ListTemplate } from "@fridgedoor/domain/lists";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";

export class ListTemplates extends Query.Service<ListTemplates>()("lists/ListTemplates", {
  success: Schema.Array(ListTemplate),
  error: Schema.Literal("unavailable"),
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => () =>
        api.listTemplates.list().pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError(() => "unavailable" as const),
        ),
    ),
  );
}
