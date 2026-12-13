import {
  Calendar,
  Event,
  OccurrencePatch,
  Override,
  SeriesPatch,
  TimedOccurrence,
  TimeValue,
  TimeZone,
  UtcDateTime,
  type RRule,
} from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpApiSchema } from "effect/http-api";

/** Nonempty string identifying a member, calendar or event UID. */
export const Id = Schema.String.check(Schema.isNonEmpty());

/** Opaque nonempty revision token supplied with conditional writes. */
export const Version = Schema.String.check(Schema.isNonEmpty());

/** Editable member display name and colour. The display name must be nonempty. */
export const MemberDetails = Schema.Struct({
  name: Schema.String.check(Schema.isNonEmpty()),
  colour: Schema.String,
});

/** Decoded member details for creating or updating a household member. */
export type MemberDetails = typeof MemberDetails.Type;

/** Household member response with identity, display details and current revision token. */
export const Member = Schema.Struct({ id: Id, ...MemberDetails.fields, version: Version });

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

/** Random, lowercase UUID v4 assigned when an operator provisions an ICS feed alias. */
export const IcsFeedAliasId = Schema.String.check(
  Schema.isUUID(4),
  Schema.isPattern(/^[a-f0-9-]+$/u),
);

/** The only public fields of a provisioned ICS feed alias. */
export const IcsFeedAlias = Schema.Struct({
  id: IcsFeedAliasId,
  label: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9](?:[A-Za-z0-9 -]{0,58}[A-Za-z0-9])?$/u)),
});

/** Initial alias subscription ownership and optional time zone for floating event times. */
export const IcsFeedAliasSubscription = Schema.Struct({
  ownerId: Schema.NullOr(Id),
  timeZone: Schema.optionalKey(TimeZone),
});

/** Decoded alias subscription creation input. */
export type IcsFeedAliasSubscription = typeof IcsFeedAliasSubscription.Type;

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
  google: Schema.optionalKey(GoogleLink),
  caldav: Schema.optionalKey(CalDavLink),
});

/** Event master and complete set of exceptions keyed by their original recurrence times. */
export const Series = Schema.Struct({ event: Event, overrides: Schema.Array(Override) });

/** Stored series with the revision token needed to update, edit or delete it. */
export const StoredEvent = Schema.Struct({ value: Series, version: Version });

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

/** Feed signal indicating subscription readiness or a committed change that callers can refetch. */
export const Change = Schema.Literals(["ready", "changed"]);

/** HTTP 404 for an unknown resource, identified by its ID or UID. */
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Id },
) {}

/** HTTP 409 when a write conflicts with the resource's current state. */
export class Conflict extends Schema.TaggedError<Conflict, { readonly brand: unique symbol }>()(
  "Conflict",
  { id: Id },
) {}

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
