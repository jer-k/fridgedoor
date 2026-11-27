import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema
} from "effect/http-api"
import { DatabaseUnavailable, Health } from "./Health.ts"

export class SystemGroup extends HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/api/health", {
    success: Health,
    error: DatabaseUnavailable.pipe(HttpApiSchema.status(503))
  })
) {}

/** The contract between `@fridgedoor/server` and every client. */
export class FridgedoorApi extends HttpApi.make("fridgedoor").add(
  SystemGroup
) {}
