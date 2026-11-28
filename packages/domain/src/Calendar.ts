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

export const Id = Schema.String.check(Schema.isNonEmpty());

export const Version = Schema.String.check(Schema.isNonEmpty());

export const MemberDetails = Schema.Struct({
  name: Schema.String.check(Schema.isNonEmpty()),
  colour: Schema.String,
});

export type MemberDetails = typeof MemberDetails.Type;

export const Member = Schema.Struct({ id: Id, ...MemberDetails.fields, version: Version });

export const CalendarSource = Schema.Literals(["local", "ics", "google", "caldav"]);

export type CalendarSource = typeof CalendarSource.Type;

export const CalendarWrite = Schema.Struct({
  value: Calendar,
  source: CalendarSource,
  ownerId: Schema.NullOr(Id),
});

export type CalendarWrite = typeof CalendarWrite.Type;

export const StoredCalendar = Schema.Struct({ ...CalendarWrite.fields, version: Version });

export const Series = Schema.Struct({ event: Event, overrides: Schema.Array(Override) });

export const StoredEvent = Schema.Struct({ value: Series, version: Version });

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

export const OccurrenceQuery = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  timeZone: TimeZone,
  calendars: Schema.optionalKey(Schema.Array(Id)),
  members: Schema.optionalKey(Schema.Array(Id)),
});

export const Change = Schema.Literals(["ready", "changed"]);

export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Id },
) {}

export class Conflict extends Schema.TaggedError<Conflict, { readonly brand: unique symbol }>()(
  "Conflict",
  { id: Id },
) {}

export class InvalidCalendarRequest extends Schema.TaggedError<
  InvalidCalendarRequest,
  { readonly brand: unique symbol }
>()("InvalidCalendarRequest", { message: Schema.String }) {}

export const CalendarErrors = [
  NotFound.pipe(HttpApiSchema.status(404)),
  Conflict.pipe(HttpApiSchema.status(409)),
  InvalidCalendarRequest.pipe(HttpApiSchema.status(400)),
] as const;
