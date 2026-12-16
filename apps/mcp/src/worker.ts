import type {} from "@cloudflare/workers-types";
import { env } from "cloudflare:workers";
import { FetchHttpClient } from "effect/http";
import { mcpWebHandler } from "./server.ts";

declare global {
  namespace Cloudflare {
    interface Env {
      readonly FRIDGEDOOR_API_URL: string;
    }
  }
}

const app = mcpWebHandler(env.FRIDGEDOOR_API_URL, FetchHttpClient.layer);

export default { fetch: (request: Request) => app.handler(request) };
