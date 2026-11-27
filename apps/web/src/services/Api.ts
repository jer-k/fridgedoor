import { FridgedoorApi } from "@fridgedoor/domain/Api";
import { Context, Layer } from "effect";
import { HttpApiClient } from "effect/http-api";

/**
 * The typed client for `@fridgedoor/server`. Queries and Commands capture
 * it; components never name it. It needs an `HttpClient`, which the entry
 * module provides as a platform Layer.
 */
export class Api extends Context.Service<Api, HttpApiClient.ForApi<typeof FridgedoorApi>>()(
  "fridgedoor/Api",
) {
  static readonly layer = Layer.effect(Api, HttpApiClient.make(FridgedoorApi));
}
