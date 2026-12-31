import { ListId, ListTemplateDetail } from "@fridgedoor/domain/lists";
import { Effect, Predicate, Schema } from "effect";
import { Query } from "effect/ui";
import { ListsApi } from "#api/services/api";
import { retryFailedRead } from "#api/queries/retry-failed-read";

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
