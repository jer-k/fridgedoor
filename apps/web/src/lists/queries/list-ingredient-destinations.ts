import { SharedList } from "@fridgedoor/domain/lists";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { ReadError, readError } from "#meals/queries/ingredient-read";

export class ListIngredientDestinations extends Query.Service<ListIngredientDestinations>()(
  "ingredient-review/ListDestinations",
  {
    success: Schema.Array(SharedList),
    error: ReadError,
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => () =>
        api.lists.list().pipe(Effect.timeout("30 seconds"), Effect.mapError(readError)),
    ),
  );
}
