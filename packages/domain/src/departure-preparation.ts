import { TimeZone, UtcDateTime } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { CalendarErrors, OccurrenceQuery, TravelMinutes } from "./calendar.ts";
import { HouseholdTimeZoneMismatch } from "./household-time-zone.ts";
import { DatabaseUnavailable, Id, Version } from "./shared.ts";
import { PartOfDay } from "./tasks.ts";

const eventParams = { calendarId: Id, uid: Id };

const eventRevisions = { eventVersion: Version, travelVersion: Version };

const planRevision = { version: Schema.NullOr(Version) };

const memberFilter = OccurrenceQuery.fields.members;

/** Identity and revisions of an explicit personal slot on a one-off chore. A null part identifies an unsectioned chore. */
export const PreparationTarget = Schema.Struct({
  taskId: Id,
  occurrenceKey: Schema.Literal("once"),
  partOfDay: Schema.NullOr(PartOfDay),
  memberId: Id,
  taskVersion: Version,
  memberVersion: Version,
});

/** One actionable personal slot offered by the task occurrence service. */
export const PreparationChoice = Schema.Struct({
  target: PreparationTarget,
  title: Schema.String,
});

/** The canonical status and opaque revision of a slot. Null means no transition has been recorded since revision tracking began. */
export const PreparationSlotState = Schema.Struct({
  status: Schema.Literals(["pending", "done", "skipped"]),
  slotVersion: Schema.NullOr(Version),
});

/** A linked personal slot and its current status from the task's canonical completion record. */
export const PreparationItem = Schema.Struct({
  ...PreparationChoice.fields,
  ...PreparationSlotState.fields,
  linkId: Id,
});

/** A timed nonrecurring departure addressable from the ordinary departures API. */
export const PreparationDeparture = Schema.Struct({
  ...eventParams,
  recurrenceKey: Id,
  title: Schema.String,
  startInstant: UtcDateTime,
  departureInstant: UtcDateTime,
  travelMinutes: TravelMinutes,
});

/** Full checklist and compact status totals for one departure. */
export const PreparationChecklist = Schema.Struct({
  ...eventRevisions,
  departure: PreparationDeparture,
  items: Schema.Array(PreparationItem),
  progress: Schema.Struct({
    pending: Schema.Natural,
    done: Schema.Natural,
    skipped: Schema.Natural,
  }),
});

/** Why an existing event cannot have a preparation checklist. */
export const PreparationUnavailableReason = Schema.Literals([
  "cancelled",
  "recurring",
  "allDay",
  "floatingTime",
  "ambiguousTime",
  "noTravel",
]);

/** An existing event outside the supported preparation scope. */
export const PreparationUnavailable = Schema.TaggedStruct("Unavailable", {
  reason: PreparationUnavailableReason,
});

const available = {
  ...planRevision,
  canLink: Schema.Boolean,
};

/** The checklist and current link mutation preconditions for a supported event. */
export const PreparationAvailable = Schema.TaggedStruct("Available", {
  ...available,
  ...PreparationChecklist.fields,
});

/** Event details with its preparation scope. */
export const DeparturePreparation = Schema.Union([PreparationUnavailable, PreparationAvailable]);

/** The available slots and current link mutation preconditions for a supported event. */
export const PreparationChoicesAvailable = Schema.TaggedStruct("Available", {
  ...available,
  ...eventRevisions,
  choices: Schema.Array(PreparationChoice),
});

/** Eligible unlinked personal chore slots and the plan revisions used when choosing them. */
export const PreparationChoices = Schema.Union([
  PreparationUnavailable,
  PreparationChoicesAvailable,
]);

/** The board read zone and optional filter on personal chore assignees. */
export const PreparationChoicesQuery = Schema.Struct({ timeZone: TimeZone, members: memberFilter });

/** Half-open departure instant range. Members filter event calendars and assignees filter checklist slots. */
export const PreparationListQuery = Schema.Struct({
  ...OccurrenceQuery.fields,
  assignees: memberFilter,
});

/** Add a personal slot using the board zone that produced the choice. A new link returns 409 if the time sampled after locking the task and member is at or after leave-by. */
export const PreparationLink = Schema.TaggedStruct("Link", {
  target: PreparationTarget,
  timeZone: TimeZone,
});

/** Remove a link from the departure checklist, including after leave-by. */
export const PreparationUnlink = Schema.TaggedStruct("Unlink", { linkId: Id });

/** Mutation of one link with the exact event, travel and checklist revisions observed by the client. */
export const PreparationChange = Schema.Struct({
  ...eventRevisions,
  ...planRevision,
  change: Schema.Union([PreparationLink, PreparationUnlink]),
});

/** A successful change and the checklist revision it produced. */
export const PreparationChanged = Schema.Struct({ version: Version, linkId: Id });

/** Check off or undo one current link using its exact observed slot state and a caller-generated UUID for retries. */
export const PreparationCompletion = Schema.Struct({
  ...eventRevisions,
  target: PreparationTarget,
  observed: PreparationSlotState,
  status: Schema.Literals(["done", "pending"]),
  timeZone: TimeZone,
  operationId: Schema.String.check(Schema.isUUID(4)),
});

/** The resulting slot state and its current link ID. */
export const PreparationCompletionChanged = Schema.Struct({
  ...PreparationSlotState.fields,
  linkId: Id,
});

/** HTTP 400 when a link request points outside the supported preparation scope. */
export class InvalidPreparationRequest extends Schema.TaggedError<
  InvalidPreparationRequest,
  { readonly brand: unique symbol }
>()("InvalidPreparationRequest", { message: Schema.String }) {}

const errors = [...CalendarErrors, InvalidPreparationRequest.pipe(HttpApiSchema.status(400))];

const boardWriteErrors = [
  HouseholdTimeZoneMismatch.pipe(HttpApiSchema.status(409)),
  DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
];

/** Versioned preparation checklists, eligible choices and links to existing chores. */
export class DeparturePreparationGroup extends HttpApiGroup.make("departurePreparation").add(
  HttpApiEndpoint.get("get", "/api/calendars/:calendarId/events/:uid/preparation", {
    params: eventParams,
    success: DeparturePreparation,
    error: errors,
  }),
  HttpApiEndpoint.get("choices", "/api/calendars/:calendarId/events/:uid/preparation/choices", {
    params: eventParams,
    query: PreparationChoicesQuery,
    success: PreparationChoices,
    error: errors,
  }),
  HttpApiEndpoint.get("list", "/api/departure-preparation", {
    query: PreparationListQuery,
    success: Schema.Array(PreparationChecklist),
    error: errors,
  }),
  HttpApiEndpoint.put("change", "/api/calendars/:calendarId/events/:uid/preparation", {
    params: eventParams,
    payload: PreparationChange,
    success: PreparationChanged,
    error: [...errors, ...boardWriteErrors],
  }),
  HttpApiEndpoint.put(
    "setCompletion",
    "/api/calendars/:calendarId/events/:uid/preparation/:linkId/completion",
    {
      params: { ...eventParams, linkId: Id },
      payload: PreparationCompletion,
      success: PreparationCompletionChanged,
      error: [...CalendarErrors, ...boardWriteErrors],
    },
  ),
) {}
