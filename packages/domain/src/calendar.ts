import {
  Calendar,
  Event,
  OccurrencePatch,
  Override,
  SeriesPatch,
  TimeValue,
  TimeZone,
} from "@fridgedoor/calendar/model";
import { Schema } from "effect";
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
