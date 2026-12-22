import { GroupedSharedList, ListId, SharedList, SharedListDetail } from "@fridgedoor/domain/lists";
import { Effect, Predicate, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

export class ListsReadFailed extends Schema.TaggedError<
  ListsReadFailed,
  { readonly brand: unique symbol }
>()("ListsReadFailed", {
  missing: Schema.Boolean,
}) {}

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

export class GetSharedList extends Query.Service<GetSharedList>()("lists/GetSharedList", {
  args: { listId: ListId },
  success: SharedListDetail,
  error: ListsReadFailed,
  staleTime: 0,
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => (params) =>
        api.lists.get({ params }).pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError(
            (error) => new ListsReadFailed({ missing: Predicate.isTagged("NotFound")(error) }),
          ),
        ),
    ),
  );
}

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
