import { IcsFeedAlias } from "@fridgedoor/domain/calendar";
import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { Api } from "../services/api.ts";

export class IcsFeedAliasesReadFailed extends Schema.TaggedError<
  IcsFeedAliasesReadFailed,
  { readonly brand: unique symbol }
>()("IcsFeedAliasesReadFailed", {}) {}

export class ListIcsFeedAliases extends Query.Service<ListIcsFeedAliases>()(
  "calendar/ListIcsFeedAliases",
  { success: Schema.Array(IcsFeedAlias), error: IcsFeedAliasesReadFailed, staleTime: 0 },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      Api,
      (api) => () =>
        api.icsFeedAliases.list().pipe(Effect.mapError(() => new IcsFeedAliasesReadFailed())),
    ),
  );
}
