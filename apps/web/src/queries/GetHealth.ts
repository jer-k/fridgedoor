import { Query } from "@effect/ui"
import { DatabaseUnavailable, Health } from "@fridgedoor/domain/Health"
import { Effect } from "effect"
import { Api } from "../services/Api.ts"

export class GetHealth extends Query.Service<GetHealth>()(
  "system/GetHealth",
  {
    success: Health,
    error: DatabaseUnavailable,
    staleTime: "30 seconds"
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function*() {
      const api = yield* Api
      return () =>
        api.system.health().pipe(
          // A server that can't be reached reads as unavailable too.
          Effect.mapError(() => new DatabaseUnavailable())
        )
    })
  )
}
