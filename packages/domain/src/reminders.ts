import { DateString, TimeZone, UtcDateTime } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from "effect/http-api";
import { DisplayId, DisplayLocalTime, DisplayVersion } from "./displays.ts";
import { Conflict, DatabaseUnavailable } from "./shared.ts";
import { PartOfDay } from "./tasks.ts";

/** Daily quiet interval on the display's own clock. A start after the end crosses midnight. */
export const ReminderQuietHours = Schema.Struct({
  start: DisplayLocalTime,
  end: DisplayLocalTime,
}).check(
  Schema.makeFilter(({ start, end }) => start !== end, {
    expected: "different quiet hours start and end times",
  }),
);

/** Per-display opt-in and reminder choices. Null disables the corresponding option. */
export const ReminderOptions = Schema.Struct({
  enabled: Schema.Boolean,
  eventLeadMinutes: Schema.NullOr(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1440 })),
  ),
  departures: Schema.Boolean,
  chores: Schema.Boolean,
  quietHours: Schema.NullOr(ReminderQuietHours),
});

/** Initial options for a display that has never saved reminders. */
export const defaultReminderOptions: typeof ReminderOptions.Type = {
  enabled: false,
  eventLeadMinutes: 15,
  departures: true,
  chores: true,
  quietHours: null,
};

/** Entire reminder settings replacement with the observed revision. */
export const ReminderSettingsWrite = Schema.Struct({
  version: DisplayVersion,
  ...ReminderOptions.fields,
});

/** Reminder settings and revision for one display installation. */
export const ReminderSettings = Schema.Struct({ id: DisplayId, ...ReminderSettingsWrite.fields });

const reminderId = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u));

const version = Schema.NullOr(DisplayId);

const action = Schema.Literals(["snooze", "dismiss"]);

/** A due reminder derived from a current occurrence. */
export const Reminder = Schema.Struct({
  reminderId,
  version,
  kind: Schema.Literals(["event", "departure", "chore"]),
  title: Schema.String,
  dueAt: UtcDateTime,
  expiresAt: Schema.NullOr(UtcDateTime),
  chore: Schema.NullOr(
    Schema.Struct({
      day: Schema.NullOr(DateString),
      partOfDay: Schema.NullOr(PartOfDay),
      dueAt: Schema.NullOr(UtcDateTime),
    }),
  ),
});

/** A display's currently actionable reminders and the effective household schedule zone. */
export const ReminderInbox = Schema.Struct({
  items: Schema.Array(Reminder),
  timeZone: TimeZone,
  quiet: Schema.Boolean,
});

/** A conditional action. Replay the same UUID and arguments after a failed connection. */
export const ReminderActionWrite = Schema.Struct({
  version,
  action,
  operationId: DisplayId,
});

const snoozeDeadline = Schema.String.check(
  Schema.makeFilter((value) => Schema.is(UtcDateTime)(value.replace(/\.\d{1,3}Z$/u, "Z")), {
    expected: "a UTC instant with optional milliseconds",
  }),
);

/** Receipt for a snooze or dismissal, including the original snooze deadline on retry. */
export const ReminderAction = Schema.Struct({
  reminderId,
  version: DisplayId,
  action,
  snoozedUntil: Schema.NullOr(snoozeDeadline),
});

/** Applies the cache policy to time-sensitive, display-specific reminder responses. */
export class ReminderResponsePolicy extends HttpApiMiddleware.Service<ReminderResponsePolicy>()(
  "fridgedoor/ReminderResponsePolicy",
) {}

const path = "/api/displays/:id/reminders";

const params = { id: DisplayId };

const query = { timeZone: TimeZone };

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const strict = { onExcessProperty: "error", reportInput: false } as const;

/** Read, configure and act on in-app reminders for a display. */
export class RemindersGroup extends HttpApiGroup.make("reminders").add(
  HttpApiEndpoint.get("getSettings", `${path}/settings`, {
    params,
    success: ReminderSettings,
    error: unavailable,
  }).middleware(ReminderResponsePolicy),
  HttpApiEndpoint.put("updateSettings", `${path}/settings`, {
    params,
    payload: ReminderSettingsWrite,
    success: ReminderSettings,
    error: [conflict, unavailable],
  })
    .middleware(ReminderResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.get("list", path, {
    params,
    query,
    success: ReminderInbox,
    error: unavailable,
  }).middleware(ReminderResponsePolicy),
  HttpApiEndpoint.post("act", `${path}/:reminderId/action`, {
    params: { ...params, reminderId },
    query,
    payload: ReminderActionWrite,
    success: ReminderAction,
    error: [conflict, unavailable],
  })
    .middleware(ReminderResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
) {}
