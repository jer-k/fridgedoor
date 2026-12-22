import { ListId, ListTemplate, ListTemplateDetail } from "@fridgedoor/domain/lists";
import { Effect, Predicate, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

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

export class GetListTemplate extends Query.Service<GetListTemplate>()("lists/GetListTemplate", {
  args: { templateId: ListId },
  success: ListTemplateDetail,
  error: Schema.Literals(["missing", "unavailable"]),
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) => (params) =>
        api.listTemplates.get({ params }).pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError((error) =>
            Predicate.isTagged(error, "NotFound") ? "missing" : "unavailable",
          ),
        ),
    ),
  );
}
