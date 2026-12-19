import { Layer } from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import { HttpRouter, type HttpClient } from "effect/http";
import packageInfo from "../package.json" with { type: "json" };
import { HouseholdApi } from "./api-client.ts";
import { skillRegistration } from "./skills.ts";
import { toolRegistration } from "./tools/index.ts";

export const protocols = [McpProtocol.v2026_07_28] as const;

export const serverInfo = {
  name: "fridgedoor",
  version: packageInfo.version,
  instructions:
    "Call household_time_zone_get first for household dates, calendar ranges and chore slots. Use its IANA timeZone. " +
    "Only when timeZone is null, use the chosen device's zone or ask the user if unknown. Never infer it from server time. Keep explicit event zones. " +
    "Tool failures set isError with a code, available details and a recovery message. Code-mode clients may throw. " +
    "See the household-basics, plan-dinners and chores-check-in skills.",
};

export const registrations = (baseUrl: string | URL) =>
  Layer.merge(toolRegistration, skillRegistration).pipe(Layer.provide(HouseholdApi.layer(baseUrl)));

const staticList = { ttl: "1 hour", cacheScope: "private" } as const;

/** Serve the MCP transport with the host's HttpClient and configured household API origin. */
export const mcpWebHandler = (baseUrl: string | URL, client: Layer.Layer<HttpClient.HttpClient>) =>
  HttpRouter.toWebHandler(
    McpServer.layerHttpRequestScoped({
      ...serverInfo,
      path: "/mcp",
      protocols,
      allowedOrigins: [],
      cacheHints: { discover: staticList, tools: staticList, skills: staticList },
      registrations: registrations(baseUrl).pipe(Layer.provide(client)),
    }),
    { disableLogger: true },
  );
