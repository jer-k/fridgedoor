import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict } from "./calendar.ts";
import { DatabaseUnavailable } from "./health.ts";

/** Random UUID generated once by a browser installation or direct client. */
export const DisplayId = Schema.String.check(Schema.isUUID(4), Schema.isLowercased());

/** The page to open from the household's home URL. */
export const DisplayLaunch = Schema.Literals(["today", "calendar", "tasks"]);

/** Initial layout at the home URL. Explicit links carry their own density. */
export const DisplayDensity = Schema.Literals(["standard", "wall"]);

/** Preferences owned by a single installation. */
export const DisplayDetails = Schema.Struct({
  launch: DisplayLaunch,
  density: DisplayDensity,
  wallIdleReturn: Schema.Boolean,
});

/** Defaults served for any valid installation ID with no saved preferences. */
export const defaultDisplayDetails: typeof DisplayDetails.Type = {
  launch: "tasks",
  density: "standard",
  wallIdleReturn: false,
};

/** Revision zero represents the absence of a saved row. */
export const DisplayVersion = Schema.Natural.check(Schema.isLessThanOrEqualTo(2_147_483_647));

/** Preferences and their current revision, suitable for a version-checked write. */
export const DisplayPreferences = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  ...DisplayDetails.fields,
});

/** Full replacement of preferences with the expected revision. */
export const DisplayWrite = Schema.Struct({
  version: DisplayVersion,
  ...DisplayDetails.fields,
});

const params = { id: DisplayId };

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

/** Read or update one installation by ID. */
export class DisplaysGroup extends HttpApiGroup.make("displays").add(
  HttpApiEndpoint.get("get", "/api/displays/:id", {
    params,
    success: DisplayPreferences,
    error: unavailable,
  }),
  HttpApiEndpoint.put("update", "/api/displays/:id", {
    params,
    payload: DisplayWrite,
    success: DisplayPreferences,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  }),
) {}
