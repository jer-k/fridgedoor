import {
  Calendar,
  DateValue,
  DateString,
  ZonedValue,
  Event,
  OccurrencePatch,
  Override,
  SeriesPatch,
  Occurrence,
  TimedOccurrence,
  TimeValue,
  TimeZone,
  UtcDateTime,
  RRule,
} from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { AdminGate } from "./admin.ts";
import { Conflict, DatabaseUnavailable, Id, NotFound, Version } from "./shared.ts";

/** Supported calendar origins in the API, including local data, ICS, Google and CalDAV. */
export const CalendarSource = Schema.Literals(["local", "ics", "google", "caldav"]);

/** Decoded source identifier persisted with household calendar metadata. */
export type CalendarSource = typeof CalendarSource.Type;

/** A Google calendar, identified by its calendar list ID, read through a connected Google account. */
export const GoogleLink = Schema.Struct({ accountId: Id, calendarId: Id });

/** Decoded link from a fridgedoor calendar to a Google calendar. */
export type GoogleLink = typeof GoogleLink.Type;

/** A discovered CalDAV calendar and the account to use to read it. */
export const CalDavLink = Schema.Struct({ accountId: Id, href: Id });

/** Allowed poll interval in seconds for an external calendar. */
export const PollIntervalSeconds = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 86_400 }),
);

/** Calendar metadata and source association. A null owner means the calendar has no household member owner. ICS calendars take a feed `url`, Google calendars a `google` link and CalDAV calendars a `caldav` link. */
export const CalendarWrite = Schema.Struct({
  value: Calendar,
  source: CalendarSource,
  ownerId: Schema.NullOr(Id),
  url: Schema.optionalKey(Id),
  google: Schema.optionalKey(GoogleLink),
  caldav: Schema.optionalKey(CalDavLink),
  pollIntervalSeconds: Schema.optionalKey(PollIntervalSeconds),
  enabled: Schema.optionalKey(Schema.Boolean),
});

/** Decoded calendar write payload, excluding the separate revision precondition. */
export type CalendarWrite = typeof CalendarWrite.Type;

/** Calendar metadata and subscription edits with a revision precondition. */
export const CalendarUpdate = Schema.Struct({ ...CalendarWrite.fields, version: Version });

/** Public external calendar sync settings and status. Feed URLs may contain private tokens and are never returned. */
export const SubscriptionStatus = Schema.Struct({
  enabled: Schema.Boolean,
  pollIntervalSeconds: PollIntervalSeconds,
  lastSyncAt: Schema.NullOr(Schema.String),
  lastError: Schema.NullOr(Schema.String),
  nextAttemptAt: Schema.NullOr(Schema.String),
});

/** Calendar metadata and ownership with the revision token for a later conditional write. */
export const StoredCalendar = Schema.Struct({
  value: Calendar,
  source: CalendarSource,
  ownerId: Schema.NullOr(Id),
  version: Version,
  sync: Schema.optionalKey(SubscriptionStatus),
  googleLinkId: Schema.optionalKey(Id),
  googleAccountUpdatedAt: Schema.optionalKey(Id),
  googleWrites: Schema.optionalKey(Schema.Literal(true)),
  google: Schema.optionalKey(GoogleLink),
  caldav: Schema.optionalKey(CalDavLink),
});

/** Event master and complete set of exceptions keyed by their original recurrence times. */
export const Series = Schema.Struct({ event: Event, overrides: Schema.Array(Override) });

/** Stored series with the revision token needed to update, edit or delete it. */
export const StoredEvent = Schema.Struct({ value: Series, version: Version });

/** Supply the reviewed checklist revision, null to require no revision, or omit to skip that check. */
export const EventReplacement = Schema.Struct({
  ...StoredEvent.fields,
  reviewedPreparationVersion: Schema.optionalKey(Schema.NullOr(Version)),
});

const appEventUidPrefix = "fridgedoor-";

const isUuidV4 = Schema.is(Schema.String.check(Schema.isUUID(4)));

/** Allocate a UID in the app's local event namespace. */
export function allocateAppEventUid(): string {
  return `${appEventUidPrefix}${SecureRandom.uuidV4Unsafe()}`;
}

/** Match the app UID convention independently of source and event provenance. */
export function isAppEventUid(uid: string): boolean {
  return uid.startsWith(appEventUidPrefix) && isUuidV4(uid.slice(appEventUidPrefix.length));
}

/** The frequency-only recurrence presets supported by the local editor. */
export const RepeatFrequency = Schema.Literals(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]);

const isRepeatFrequency = Schema.is(RepeatFrequency);

/** Match a frequency-only recurrence rule whose weekday or date comes from the series start. */
export function isRepeatPresetRule(
  rule: RRule,
): rule is { readonly freq: typeof RepeatFrequency.Type } {
  return isRepeatFrequency(rule.freq) && Object.keys(rule).length === 1;
}

/** Check the source and provider links independently of the stored event's provenance. */
export function isLocalEditCalendar(calendar: typeof StoredCalendar.Type, calendarId: string) {
  return (
    calendar.source === "local" &&
    calendar.value.id === calendarId &&
    calendar.google === undefined &&
    calendar.caldav === undefined
  );
}

/** The ICS parser supplies a DTSTAMP even when the source omits it. Detached imports can also carry RECURRENCE-ID in extra properties. */
function hasLocalEventProvenance(event: Pick<Event, "provider" | "dtstamp" | "extra">): boolean {
  return (
    event.provider === undefined &&
    event.dtstamp === undefined &&
    !event.extra?.properties?.some(([name]) => name.toLowerCase() === "recurrence-id")
  );
}

/** Check event eligibility independently of calendar source and recurrence rules. */
export function isEligibleForLocalEditor(event: Event): boolean {
  return (
    event.rdates === undefined &&
    event.exdates === undefined &&
    event.status !== "cancelled" &&
    hasLocalEventProvenance(event)
  );
}

/** A local one-off can be edited or deleted only when it has no recurrence or exceptions. */
export function isEditableEvent({ value: { event, overrides } }: typeof StoredEvent.Type): boolean {
  return event.rrule === undefined && overrides.length === 0 && isEligibleForLocalEditor(event);
}

/** Only app series using a supported preset and local exceptions are eligible for local editing or removal. */
export function isEditableSeries({
  value: { event, overrides },
}: typeof StoredEvent.Type): boolean {
  return (
    isAppEventUid(event.uid) &&
    event.rrule !== undefined &&
    isRepeatPresetRule(event.rrule) &&
    isEligibleForLocalEditor(event) &&
    overrides.every(({ patch }) => patch === undefined || hasLocalEventProvenance(patch))
  );
}

/** Each action requires the event revision. Whole-series removal also requires the number of saved exceptions reviewed. */
export const LocalEventRemoval = Schema.Union([
  Schema.Struct({
    scope: Schema.Literal("one-off"),
    version: Version,
    recurrenceId: Schema.optionalKey(Schema.Never),
  }),
  Schema.Struct({ scope: Schema.Literal("occurrence"), version: Version, recurrenceId: TimeValue }),
  Schema.Struct({
    scope: Schema.Literal("series"),
    version: Version,
    reviewedExceptionCount: Schema.Natural,
    recurrenceId: Schema.optionalKey(Schema.Never),
  }),
]);

/** Series edit request. A null patch in scope this cancels the occurrence identified by its original start. */
export const EditSeries = Schema.Union([
  Schema.Struct({
    scope: Schema.Literal("this"),
    recurrenceId: TimeValue,
    patch: Schema.NullOr(OccurrencePatch),
  }),
  Schema.Struct({
    scope: Schema.Literal("following"),
    recurrenceId: TimeValue,
    patch: SeriesPatch,
    newUid: Schema.optionalKey(Id),
  }),
  Schema.Struct({ scope: Schema.Literal("all"), patch: SeriesPatch }),
]);

const OccurrenceFilter = Schema.Array(Id).check(Schema.isMaxLength(200));

/** Half-open instant query in the given read zone. Each optional calendar or member filter accepts up to 200 IDs. */
export const OccurrenceQuery = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  timeZone: TimeZone,
  calendars: Schema.optionalKey(OccurrenceFilter),
  members: Schema.optionalKey(OccurrenceFilter),
});

/** Household reminder exception for a series, with its own revision and the observed event revision. */
export const EventReminderException = Schema.Struct({
  allowed: Schema.Boolean,
  version: Schema.NullOr(Version),
  eventVersion: Version,
});

/** Longest supported travel duration in elapsed minutes. */
export const maxTravelMinutes = 1_440;

/** Whole elapsed minutes before a timed event's actual start. */
export const TravelMinutes = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: maxTravelMinutes }),
);

/** Household travel setting and conditional write for one calendar and event UID. A null duration clears travel. */
export const EventTravel = Schema.Struct({
  travelMinutes: Schema.NullOr(TravelMinutes),
  version: Schema.NullOr(Version),
  eventVersion: Version,
});

/** A timed occurrence, its departure instant and both revisions from the same read snapshot. */
export const Departure = Schema.Struct({
  eventVersion: Version,
  travelVersion: Version,
  occurrence: TimedOccurrence,
  travelMinutes: TravelMinutes,
  departureInstant: UtcDateTime,
});

/** HTTP 400 with a diagnostic for invalid calendar data or an unsupported operation. */
export class InvalidCalendarRequest extends Schema.TaggedError<
  InvalidCalendarRequest,
  { readonly brand: unique symbol }
>()("InvalidCalendarRequest", { message: Schema.String }) {}

/** HTTP 413 reporting the configured maximum ICS upload size in bytes. */
export class IcsUploadTooLarge extends Schema.TaggedError<
  IcsUploadTooLarge,
  { readonly brand: unique symbol }
>()("IcsUploadTooLarge", { limit: Schema.Int }) {}

/** HTTP 500 when a stored calendar cannot be exported as a text/calendar feed. */
export class CalendarFeedUnavailable extends Schema.TaggedError<
  CalendarFeedUnavailable,
  { readonly brand: unique symbol }
>()("CalendarFeedUnavailable", {}) {}

/** Shared API mapping for missing resources, version conflicts and invalid calendar requests. */
export const CalendarErrors = [
  NotFound.pipe(HttpApiSchema.status(404)),
  Conflict.pipe(HttpApiSchema.status(409)),
  InvalidCalendarRequest.pipe(HttpApiSchema.status(400)),
] as const;

/** HTTP 422 when the remote calendar could not be downloaded or parsed. */
export class SubscriptionFeedError extends Schema.TaggedError<
  SubscriptionFeedError,
  { readonly brand: unique symbol }
>()("SubscriptionFeedError", { message: Schema.String }) {}

/** HTTP 403 when a caller tries to edit events in an ICS subscription or a Google calendar. */
export class ReadOnlyCalendar extends Schema.TaggedError<
  ReadOnlyCalendar,
  { readonly brand: unique symbol }
>()("ReadOnlyCalendar", { id: Id }) {}

/** Calendar errors for event and ICS upload mutations. */
export const CalendarMutationErrors = [
  ...CalendarErrors,
  ReadOnlyCalendar.pipe(HttpApiSchema.status(403)),
] as const;

/** HTTP 503 when the server has no Google OAuth client, or no redirect URI for the web flow. */
export class GoogleNotConfigured extends Schema.TaggedError<
  GoogleNotConfigured,
  { readonly brand: unique symbol }
>()("GoogleNotConfigured", { message: Schema.String }) {}

const calendarParams = { calendarId: Id };

const eventParams = { calendarId: Id, uid: Id };

const precondition = { version: Version };

const calendarSyncErrors = [
  ...CalendarErrors,
  SubscriptionFeedError.pipe(HttpApiSchema.status(422)),
  GoogleNotConfigured.pipe(HttpApiSchema.status(503)),
  CalendarFeedUnavailable.pipe(HttpApiSchema.status(500)),
] as const;

/** Target an original slot by its date or UTC start, never by a moved start. */
export const GoogleTarget = Schema.Struct({
  scope: Schema.optionalKey(Schema.Literals(["this", "series"])),
  recurrenceId: Schema.optionalKey(Schema.Union([DateString, UtcDateTime])),
});

/** One ordinary appointment. All-day dates end exclusively. Timed endpoints use the same IANA zone. */
export const GoogleAppointment = Schema.Struct({
  rrule: Schema.optionalKey(
    RRule.check(
      Schema.makeFilter(isRepeatPresetRule, { expected: "a repeat preset without modifiers" }),
    ),
  ),
  title: Schema.String.check(Schema.isNonEmpty(), Schema.isTrimmed()),
  start: Schema.Union([DateValue, ZonedValue]),
  end: Schema.Union([DateValue, ZonedValue]),
  location: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
});

/** Decoded fields of an outbound Google appointment. */
export type GoogleAppointment = typeof GoogleAppointment.Type;

/** The reviewed destination revision and one UUID retained through uncertain retries. */
export const GoogleCreate = Schema.Struct({
  linkId: Id,
  requestId: Schema.String.check(Schema.isUUID(4), Schema.isLowercased()),
  event: GoogleAppointment,
});

/** The reviewed link and event revision must still match for an edit. */
export const GoogleUpdate = Schema.Struct({
  ...GoogleTarget.fields,
  linkId: Id,
  version: Version,
  event: GoogleAppointment,
});

/** Administrator approval is bound to the reviewed link and account revision. */
export const GoogleWriteAccess = Schema.Struct({
  linkId: Id,
  accountUpdatedAt: Id,
  enabled: Schema.Boolean,
});

/** HTTP 502 when Google may have committed a write that the local mirror cannot yet confirm. */
export class GoogleWriteUnconfirmed extends Schema.TaggedError<
  GoogleWriteUnconfirmed,
  { readonly brand: unique symbol }
>()("GoogleWriteUnconfirmed", {}) {}

const googleWriteErrors = [
  GoogleWriteUnconfirmed.pipe(HttpApiSchema.status(502)),
  ...calendarSyncErrors,
  ReadOnlyCalendar.pipe(HttpApiSchema.status(403)),
] as const;

const ics = Schema.String.pipe(HttpApiSchema.asText({ contentType: "text/calendar" }));

/** Calendar metadata, membership associations and text/calendar import and export endpoints. */
export class CalendarsGroup extends HttpApiGroup.make("calendars").add(
  HttpApiEndpoint.get("list", "/api/calendars", { success: Schema.Array(StoredCalendar) }),
  HttpApiEndpoint.get("get", "/api/calendars/:calendarId", {
    params: calendarParams,
    success: StoredCalendar,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.post("create", "/api/calendars", {
    payload: CalendarWrite,
    success: StoredCalendar.pipe(HttpApiSchema.status(201)),
    error: calendarSyncErrors,
  }),
  HttpApiEndpoint.put("update", "/api/calendars/:calendarId", {
    params: calendarParams,
    payload: CalendarUpdate,
    success: StoredCalendar,
    error: calendarSyncErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/calendars/:calendarId", {
    params: calendarParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.post("refresh", "/api/calendars/:calendarId/refresh", {
    params: calendarParams,
    success: StoredCalendar,
    error: calendarSyncErrors,
  }),
  HttpApiEndpoint.put("setGoogleWrites", "/api/calendars/:calendarId/google-writes", {
    params: calendarParams,
    payload: GoogleWriteAccess,
    success: StoredCalendar,
    error: googleWriteErrors,
  }).middleware(AdminGate),
  HttpApiEndpoint.post("createGoogleEvent", "/api/calendars/:calendarId/google-events", {
    params: calendarParams,
    payload: GoogleCreate,
    success: StoredEvent,
    error: googleWriteErrors,
  }),
  HttpApiEndpoint.put("updateGoogleEvent", "/api/calendars/:calendarId/google-events/:uid", {
    params: eventParams,
    payload: GoogleUpdate,
    success: StoredEvent,
    error: googleWriteErrors,
  }),
  HttpApiEndpoint.delete("deleteGoogleEvent", "/api/calendars/:calendarId/google-events/:uid", {
    params: eventParams,
    query: { version: Version, linkId: Id, ...GoogleTarget.fields },
    success: HttpApiSchema.NoContent,
    error: googleWriteErrors,
  }),
  HttpApiEndpoint.post("importIcs", "/api/calendars/:calendarId/import", {
    params: calendarParams,
    query: precondition,
    payload: ics,
    success: Schema.Struct({ imported: Schema.Int, version: Version }),
    error: [...CalendarMutationErrors, IcsUploadTooLarge.pipe(HttpApiSchema.status(413))],
  }),
  HttpApiEndpoint.get("exportIcs", "/api/calendars/:calendarId/feed.ics", {
    params: calendarParams,
    success: ics,
    error: [...CalendarErrors, CalendarFeedUnavailable.pipe(HttpApiSchema.status(500))],
  }),
) {}

/** Series management, household travel and occurrence expansion. */
export class EventsGroup extends HttpApiGroup.make("events").add(
  HttpApiEndpoint.get("list", "/api/calendars/:calendarId/events", {
    params: calendarParams,
    success: Schema.Array(StoredEvent),
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get("get", "/api/calendars/:calendarId/events/:uid", {
    params: eventParams,
    success: StoredEvent,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.post("create", "/api/calendars/:calendarId/events", {
    params: calendarParams,
    payload: Series,
    success: StoredEvent.pipe(HttpApiSchema.status(201)),
    error: CalendarMutationErrors,
  }),
  HttpApiEndpoint.put("update", "/api/calendars/:calendarId/events/:uid", {
    params: eventParams,
    payload: EventReplacement,
    success: StoredEvent,
    error: CalendarMutationErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/calendars/:calendarId/events/:uid", {
    params: eventParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: CalendarMutationErrors,
  }),
  HttpApiEndpoint.post("removeLocal", "/api/calendars/:calendarId/events/:uid/remove", {
    params: eventParams,
    payload: LocalEventRemoval,
    success: HttpApiSchema.NoContent,
    error: CalendarMutationErrors,
  }),
  HttpApiEndpoint.post("edit", "/api/calendars/:calendarId/events/:uid/edit", {
    params: eventParams,
    payload: Schema.Struct({ ...precondition, timeZone: TimeZone, edit: EditSeries }),
    success: Schema.Array(StoredEvent),
    error: CalendarMutationErrors,
  }),
  HttpApiEndpoint.get("getTravel", "/api/calendars/:calendarId/events/:uid/travel", {
    params: eventParams,
    success: EventTravel,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.put("setTravel", "/api/calendars/:calendarId/events/:uid/travel", {
    params: eventParams,
    payload: EventTravel,
    success: EventTravel,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get(
    "getReminderException",
    "/api/calendars/:calendarId/events/:uid/reminder-exception",
    {
      params: eventParams,
      success: EventReminderException,
      error: [...CalendarErrors, DatabaseUnavailable.pipe(HttpApiSchema.status(503))],
    },
  ),
  HttpApiEndpoint.put(
    "setReminderException",
    "/api/calendars/:calendarId/events/:uid/reminder-exception",
    {
      params: eventParams,
      payload: EventReminderException,
      success: EventReminderException,
      error: [...CalendarErrors, DatabaseUnavailable.pipe(HttpApiSchema.status(503))],
    },
  ),
  HttpApiEndpoint.get("occurrences", "/api/occurrences", {
    query: OccurrenceQuery,
    success: Schema.Array(Occurrence),
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get("departures", "/api/departures", {
    query: OccurrenceQuery,
    success: Schema.Array(Departure),
    error: CalendarErrors,
  }),
) {}
