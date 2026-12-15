import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Context, Layer } from "effect";
import { HttpApiClient } from "effect/http-api";

export class HouseholdApi extends Context.Service<
  HouseholdApi,
  HttpApiClient.ForApi<typeof FridgedoorApi>
>()("@fridgedoor/mcp/HouseholdApi") {
  static layer(baseUrl: string | URL) {
    return Layer.effect(HouseholdApi, HttpApiClient.make(FridgedoorApi, { baseUrl }));
  }
}
