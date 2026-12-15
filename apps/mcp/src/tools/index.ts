import { Effect, Layer } from "effect";
import { McpServer, Toolkit } from "effect/ai";
import { HouseholdApi } from "../api-client.ts";
import { calendarTools } from "./calendars.ts";
import { countdownTools } from "./countdowns.ts";
import { preparationTools } from "./departure-preparation.ts";
import { dinnerTools } from "./dinners.ts";
import { displayTools } from "./displays.ts";
import { feedTools } from "./feeds.ts";
import { timerTools } from "./kitchen-timers.ts";
import { listTools } from "./lists.ts";
import { memberTools } from "./members.ts";
import { taskTools } from "./tasks.ts";
import { weatherTools } from "./weather.ts";

export const tools = [
  ...calendarTools,
  ...countdownTools,
  ...preparationTools,
  ...dinnerTools,
  ...displayTools,
  ...feedTools,
  ...timerTools,
  ...listTools,
  ...memberTools,
  ...taskTools,
  ...weatherTools,
];

export const exclusions = {
  "system.health": "Operational health check.",
  "changes.stream": "Long-lived change stream.",
  "google.startAuthorization": "Browser OAuth and authorization credentials.",
  "google.completeAuthorization": "Browser OAuth and authorization credentials.",
  "google.listAccounts": "Account management and identifying account details.",
  "google.connect": "Account management and credentials.",
  "google.disconnect": "Account management and credentials.",
  "caldav.listAccounts": "Account management and identifying account details.",
  "caldav.connect": "Account management and credentials.",
  "caldav.disconnect": "Account management and credentials.",
  "calendars.importIcs": "Bulk ICS upload.",
  "calendars.exportIcs": "Bulk ICS export.",
  "icsFeedAliases.subscribe": "Private feed subscription provisioning.",
};

const toolkit = Toolkit.make(...tools.map(({ tool }) => tool));

export const toolRegistration = McpServer.toolkit(toolkit).pipe(
  Layer.provide(
    toolkit.toLayer(
      Effect.map(HouseholdApi, (client) =>
        Object.fromEntries(tools.map(({ tool, handler }) => [tool.name, handler(client)])),
      ),
    ),
  ),
);
