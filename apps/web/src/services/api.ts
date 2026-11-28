import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Context, Layer } from "effect";
import { HttpApiClient } from "effect/http-api";

/**
 * Typed server client captured by queries and commands. The web entry point
 * provides the platform HttpClient layer.
 */
export class Api extends Context.Service<Api, HttpApiClient.ForApi<typeof FridgedoorApi>>()(
  "fridgedoor/Api",
) {
  static readonly layer = Layer.effect(Api, HttpApiClient.make(FridgedoorApi));
}
