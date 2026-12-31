import { Query } from "effect/ui";
import { Health } from "@fridgedoor/domain/health";
import { DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect } from "effect";
import { SystemApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

export class GetHealth extends Query.Service<GetHealth>()("system/GetHealth", {
  success: Health,
  error: DatabaseUnavailable,
  staleTime: "30 seconds",
  refetchInterval: retryFailedRead,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* SystemApi;

      return () =>
        api.system.health().pipe(
          Effect.timeout("30 seconds"),
          Effect.mapError(() => new DatabaseUnavailable()),
        );
    }),
  );
}
