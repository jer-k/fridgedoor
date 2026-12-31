import { ListId, SharedListDetail } from "@fridgedoor/domain/lists";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { ReadError, readError } from "#meals/queries/ingredient-read";

export class GetIngredientDestination extends Query.Service<GetIngredientDestination>()(
  "ingredient-review/GetDestination",
  {
    args: { listId: ListId },
    success: SharedListDetail,
    error: ReadError,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => (params) =>
        api.lists.get({ params }).pipe(Effect.timeout("30 seconds"), Effect.mapError(readError)),
    ),
  );
}
