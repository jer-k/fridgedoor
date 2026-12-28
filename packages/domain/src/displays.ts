import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from "effect/http-api";
import { Conflict, DatabaseUnavailable } from "./shared.ts";

/** Random UUID generated once by a browser installation or direct client. */
export const DisplayId = Schema.String.check(Schema.isUUID(4), Schema.isLowercased());

export const DisplayLaunch = Schema.Literals(["today", "calendar", "tasks"]);

/** Initial layout at the home URL. Explicit links carry their own density. */
export const DisplayDensity = Schema.Literals(["standard", "wall"]);

export const DisplayDetails = Schema.Struct({
  launch: DisplayLaunch,
  density: DisplayDensity,
  wallIdleReturn: Schema.Boolean,
});

export const defaultDisplayDetails: typeof DisplayDetails.Type = {
  launch: "tasks",
  density: "standard",
  wallIdleReturn: false,
};

/** Revision zero represents the absence of a saved row. */
export const DisplayVersion = Schema.Natural.check(Schema.isLessThanOrEqualTo(2_147_483_647));

export const DisplayPreferences = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  ...DisplayDetails.fields,
});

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

/** Today sections in their existing reading order, with their default visibility and width. */
export const defaultTodayWidgets = [
  { id: "weather", visible: true, size: "standard" },
  { id: "kitchen-timers", visible: true, size: "standard" },
  { id: "up-next", visible: true, size: "wide" },
  { id: "departure", visible: true, size: "standard" },
  { id: "tonight", visible: true, size: "standard" },
  { id: "countdown", visible: true, size: "standard" },
  { id: "agenda", visible: true, size: "standard" },
  { id: "chores", visible: true, size: "standard" },
  { id: "announcements", visible: true, size: "standard" },
  { id: "rewards-progress", visible: false, size: "standard" },
] as const;

/** Stable ID for a configurable section of Today. */
export const TodayWidgetId = Schema.Literals(defaultTodayWidgets.map(({ id }) => id));

/** One column or the full row when space permits. Both sizes stack on narrow screens. */
export const TodayWidgetSize = Schema.Literals(["standard", "wide"]);

/** Visibility and width of a Today section, including sections currently hidden. */
export const TodayWidget = Schema.Struct({
  id: TodayWidgetId,
  visible: Schema.Boolean,
  size: TodayWidgetSize,
});

/** Ordered widgets with distinct IDs. Persisted layouts may predate newly added IDs. */
export const TodayWidgets = Schema.Array(TodayWidget).check(
  Schema.makeFilter<ReadonlyArray<typeof TodayWidget.Type>>(
    (widgets) => new Set(widgets.map(({ id }) => id)).size === widgets.length,
    { expected: "unique Today widget IDs" },
  ),
);

const completeTodayWidgets = TodayWidgets.check(
  Schema.isBetweenLength(defaultTodayWidgets.length, defaultTodayWidgets.length),
);

/** Effective Today layout, with a revision independent of the other display settings. */
export const TodayLayout = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  customized: Schema.Boolean,
  widgets: completeTodayWidgets,
});

const writableTodayWidgets = TodayWidgets.check(
  Schema.isBetweenLength(defaultTodayWidgets.length - 1, defaultTodayWidgets.length),
  Schema.makeFilter<ReadonlyArray<typeof TodayWidget.Type>>(
    (widgets) =>
      widgets.length === defaultTodayWidgets.length ||
      widgets.every(({ id }) => id !== "rewards-progress"),
    { expected: "all Today widget IDs, with rewards-progress optional for legacy clients" },
  ),
);

/** Replace the widget order or restore the default with null, using the observed revision. */
export const TodayLayoutWrite = Schema.Struct({
  version: DisplayVersion,
  widgets: Schema.NullOr(writableTodayWidgets),
});

export const DisplayColorScheme = Schema.Literals(["system", "light", "dark"]);

export const DisplayPalette = Schema.Literals(["orchard", "cider", "plum", "slate"]);

const appearanceFields = { colorScheme: DisplayColorScheme, palette: DisplayPalette };

export const defaultDisplayAppearance = { colorScheme: "system", palette: "orchard" } as const;

export const DisplayAppearance = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  ...appearanceFields,
});

export const DisplayAppearanceWrite = Schema.Struct({
  version: DisplayVersion,
  ...appearanceFields,
});

const screensaverFields = {
  enabled: Schema.Boolean,
  idleSeconds: Schema.Int.check(Schema.isBetween({ minimum: 120, maximum: 3600 })),
  slideSeconds: Schema.Int.check(Schema.isBetween({ minimum: 10, maximum: 120 })),
};

export const defaultDisplayScreensaver = {
  enabled: false,
  idleSeconds: 300,
  slideSeconds: 30,
} as const;

export const DisplayScreensaver = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  ...screensaverFields,
});

export const DisplayScreensaverWrite = Schema.Struct({
  version: DisplayVersion,
  ...screensaverFields,
});

export const DisplayScreensaverCapability = Schema.Struct({
  id: DisplayId,
  version: DisplayVersion,
  enabled: Schema.Boolean,
  privatePhotosAllowed: Schema.Boolean,
});

export class ScreensaverCapabilityResponsePolicy extends HttpApiMiddleware.Service<ScreensaverCapabilityResponsePolicy>()(
  "fridgedoor/ScreensaverCapabilityResponsePolicy",
) {}

const params = { id: DisplayId };

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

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
  HttpApiEndpoint.get("getTodayLayout", "/api/displays/:id/today-layout", {
    params,
    success: TodayLayout,
    error: unavailable,
  }),
  HttpApiEndpoint.put("updateTodayLayout", "/api/displays/:id/today-layout", {
    params,
    payload: TodayLayoutWrite,
    success: TodayLayout,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  }),
  HttpApiEndpoint.get("getAppearance", "/api/displays/:id/appearance", {
    params,
    success: DisplayAppearance,
    error: unavailable,
  }),
  HttpApiEndpoint.put("updateAppearance", "/api/displays/:id/appearance", {
    params,
    payload: DisplayAppearanceWrite,
    success: DisplayAppearance,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  }),
  HttpApiEndpoint.get("getScreensaver", "/api/displays/:id/screensaver", {
    params,
    success: DisplayScreensaver,
    error: unavailable,
  }),
  HttpApiEndpoint.get("getScreensaverCapability", "/api/displays/:id/screensaver/capability", {
    params,
    success: DisplayScreensaverCapability,
    error: unavailable,
  }).middleware(ScreensaverCapabilityResponsePolicy),
  HttpApiEndpoint.put("updateScreensaver", "/api/displays/:id/screensaver", {
    params,
    payload: DisplayScreensaverWrite,
    success: DisplayScreensaver,
    error: [Conflict.pipe(HttpApiSchema.status(409)), unavailable],
  }).annotate(HttpApi.PayloadParseOptions, { onExcessProperty: "error", reportInput: false }),
) {}
