import { AdminAccess } from "@fridgedoor/domain/admin";
import { Effect, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";
import { AdminApi } from "../services/api.ts";

export class GetAdminAccess extends Query.Service<GetAdminAccess>()("admin/GetAdminAccess", {
  success: AdminAccess,
  error: Schema.Literal("unavailable"),
  staleTime: 0,
  refetchInterval: (result) => (AsyncResult.isFailure(result) ? "5 seconds" : undefined),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AdminApi,
      ({ admin }) =>
        () =>
          admin.access().pipe(
            Effect.timeout("6 seconds"),
            Effect.mapError(() => "unavailable" as const),
          ),
    ),
  );
}
