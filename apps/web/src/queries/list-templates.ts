import { ListTemplate } from "@fridgedoor/domain/lists";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Api } from "../services/api.ts";

export class ListTemplates extends Query.Service<ListTemplates>()("lists/ListTemplates", {
  success: Schema.Array(ListTemplate),
  error: Schema.Literal("unavailable"),
  staleTime: 0,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () =>
        api.listTemplates.list().pipe(
          Effect.timeout("8 seconds"),
          Effect.mapError(() => "unavailable" as const),
        ),
    ),
  );
}
