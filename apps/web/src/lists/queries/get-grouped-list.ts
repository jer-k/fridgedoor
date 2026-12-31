import { GroupedSharedList, ListId } from "@fridgedoor/domain/lists";
import { Effect, Predicate } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";
import { ListsReadFailed } from "./lists-read-failed.ts";

export class GetGroupedList extends Query.Service<GetGroupedList>()("lists/GetGroupedList", {
  args: { listId: ListId },
  success: GroupedSharedList,
  error: ListsReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => (params) =>
        api.lists.getGrouped({ params }).pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError(
            (error) => new ListsReadFailed({ missing: Predicate.isTagged("NotFound")(error) }),
          ),
        ),
    ),
  );
}
