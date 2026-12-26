import { Effect, Layer, Result, Schema } from "effect";
import { McpSchema, McpServer, Toolkit } from "effect/ai";
import { HouseholdApi } from "../api-client.ts";
import { HouseholdToolError } from "../tool-error.ts";
import { allowanceTools } from "./allowances.ts";
import { announcementTools } from "./announcements.ts";
import { calendarTools } from "./calendars.ts";
import { countdownTools } from "./countdowns.ts";
import { preparationTools } from "./departure-preparation.ts";
import { dinnerTools } from "./dinners.ts";
import { displayTools } from "./displays.ts";
import { feedTools } from "./feeds.ts";
import { householdTimeZoneTools } from "./household-time-zone.ts";
import { timerTools } from "./kitchen-timers.ts";
import { listTools } from "./lists.ts";
import { memberTools } from "./members.ts";
import { reminderTools } from "./reminders.ts";
import { rewardTools } from "./rewards.ts";
import { taskTools } from "./tasks.ts";
import { weatherTools } from "./weather.ts";

export const tools = [
  ...allowanceTools,
  ...announcementTools,
  ...calendarTools,
  ...countdownTools,
  ...preparationTools,
  ...dinnerTools,
  ...displayTools,
  ...feedTools,
  ...householdTimeZoneTools,
  ...timerTools,
  ...listTools,
  ...memberTools,
  ...reminderTools,
  ...rewardTools,
  ...taskTools,
  ...weatherTools,
];

export const exclusions = {
  "admin.access": "Installation administrator access configuration.",
  "admin.get": "Installation administration and browser credentials.",
  "admin.update": "Installation administration and browser credentials.",
  "photoLibrary.library":
    "Private household photos require administrator credentials or display-only proofs.",
  "photoLibrary.change":
    "Private household photos require administrator credentials or display-only proofs.",
  "photoLibrary.upload":
    "Private household photos require administrator credentials or display-only proofs.",
  "photoLibrary.thumbnail":
    "Private household photos require administrator credentials or display-only proofs.",
  "wallPhotos.offer":
    "Private household photos require administrator credentials or display-only proofs.",
  "wallPhotos.accept":
    "Private household photos require administrator credentials or display-only proofs.",
  "wallPhotos.album":
    "Private household photos require administrator credentials or display-only proofs.",
  "wallPhotos.slide":
    "Private household photos require administrator credentials or display-only proofs.",
  "wallPhotos.stop":
    "Private household photos require administrator credentials or display-only proofs.",
  "displayPairing.start": "Display pairing requires a browser proof or administrator credentials.",
  "displayPairing.status": "Display pairing requires a browser proof or administrator credentials.",
  "displayPairing.unlink": "Display pairing requires a browser proof or administrator credentials.",
  "calendars.setGoogleWrites":
    "Granting or revoking Google publishing requires protected administrator credentials.",
  "namedDisplays.list": "Display pairing requires a browser proof or administrator credentials.",
  "namedDisplays.approve": "Display pairing requires a browser proof or administrator credentials.",
  "namedDisplays.update": "Display pairing requires a browser proof or administrator credentials.",
  "namedDisplays.unlink": "Display pairing requires a browser proof or administrator credentials.",
  "system.health": "Operational health check.",
  "changes.stream": "Long-lived change stream.",
  "google.startAuthorization": "Browser OAuth and authorization credentials.",
  "google.completeAuthorization": "Browser OAuth and authorization credentials.",
  "google.listCalendars": "Requires an account ID that tools cannot discover.",
  "google.listAccounts": "Account management and identifying account details.",
  "google.connect": "Account management and credentials.",
  "google.disconnect": "Account management and credentials.",
  "caldav.listCalendars": "Requires an account ID that tools cannot discover.",
  "caldav.listAccounts": "Account management and identifying account details.",
  "caldav.connect": "Account management and credentials.",
  "caldav.disconnect": "Account management and credentials.",
  "calendars.importIcs": "Bulk ICS upload.",
  "calendars.exportIcs": "Bulk ICS export.",
  "icsFeedAliases.subscribe": "Private feed subscription provisioning.",
};

const toolkit = Toolkit.make(...tools.map(({ tool }) => tool));

const decodeFailure = Schema.decodeUnknownResult(Schema.fromJsonString(HouseholdToolError));

const encodeFailure = Schema.encodeSync(HouseholdToolError);

/** Preserve the Toolkit's descriptors and project its declared failures into structured MCP results. */
export const toolRegistration = Layer.effectDiscard(
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;

    yield* McpServer.registerToolkit(toolkit).pipe(
      Effect.provideService(McpServer.McpServer, {
        ...server,
        addTool: (registration) =>
          server.addTool({
            ...registration,
            handle: (payload) =>
              Effect.map(registration.handle(payload), (result) => {
                if (!(result instanceof McpSchema.CallToolResult) || result.isError !== true)
                  return result;

                const [content] = result.content;

                if (content?.type !== "text") return result;

                const decoded = decodeFailure(content.text);

                if (Result.isFailure(decoded)) return result;

                return new McpSchema.CallToolResult({
                  ...result,
                  content: [{ type: "text", text: decoded.success.message }],
                  structuredContent: encodeFailure(decoded.success),
                });
              }),
          }),
      }),
    );
  }),
).pipe(
  Layer.provide(
    toolkit.toLayer(
      Effect.map(HouseholdApi, (client) =>
        Object.fromEntries(tools.map(({ tool, handler }) => [tool.name, handler(client)])),
      ),
    ),
  ),
);
