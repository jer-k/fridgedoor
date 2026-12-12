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

/** Local wall-clock time in 24-hour HH:mm format. */
export const DisplayLocalTime = Schema.String.check(
  Schema.isPattern(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u),
  Schema.isBetweenLength(5, 5),
);

const nightScheduleFields = {
  enabled: Schema.Boolean,
  start: DisplayLocalTime,
  end: DisplayLocalTime,
};

const distinctTimes = Schema.makeFilter<{ readonly start: string; readonly end: string }>(
  ({ start, end }) => start !== end,
  { expected: "different start and end times" },
);

/** Default dim clock schedule for a display that has never saved one. */
export const defaultNightSchedule = { enabled: false, start: "22:00", end: "07:00" } as const;

/** Daily dim clock schedule and its revision, independent of display preferences. */
export const NightSchedule = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  ...nightScheduleFields,
}).check(distinctTimes);

/** Full schedule replacement with the expected schedule revision. */
export const NightScheduleWrite = Schema.Struct({
  version: DisplayVersion,
  ...nightScheduleFields,
}).check(distinctTimes);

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
  HttpApiEndpoint.get("getNightSchedule", "/api/displays/:id/night-schedule", {
    params,
    success: NightSchedule,
    error: unavailable,
  }),
  HttpApiEndpoint.put("updateNightSchedule", "/api/displays/:id/night-schedule", {
    params,
    payload: NightScheduleWrite,
    success: NightSchedule,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  }),
) {}
