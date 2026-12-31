import { SharedList } from "@fridgedoor/domain/lists";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { ListsReadFailed } from "./lists-read-failed.ts";

export class ListSharedLists extends Query.Service<ListSharedLists>()("lists/ListSharedLists", {
  success: Schema.Array(SharedList),
  error: ListsReadFailed,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => () =>
        api.lists.list().pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError(() => new ListsReadFailed({ missing: false })),
        ),
    ),
  );
}
