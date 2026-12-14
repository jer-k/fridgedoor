import { Query } from "effect/ui";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { SystemApi } from "../services/api.ts";

export class GetHealth extends Query.Service<GetHealth>()("system/GetHealth", {
  success: Health,
  error: DatabaseUnavailable,
  staleTime: "30 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* SystemApi;

      return () => api.system.health().pipe(Effect.mapError(() => new DatabaseUnavailable()));
    }),
  );
}
