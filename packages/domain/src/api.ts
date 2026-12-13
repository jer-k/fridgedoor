import { Occurrence, TimeZone } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import {
  CalDavAccount,
  CalDavCalendar,
  CalDavRequestFailed,
  ConnectCalDavAccount,
} from "./caldav.ts";
import {
  CalendarErrors,
  CalendarFeedUnavailable,
  CalendarMutationErrors,
  CalendarUpdate,
  CalendarWrite,
  Change,
  Departure,
  EditSeries,
  EventTravel,
  Id,
  IcsFeedAlias,
  IcsFeedAliasId,
  IcsFeedAliasSubscription,
  IcsUploadTooLarge,
  LocalEventRemoval,
  Member,
  MemberDetails,
  OccurrenceQuery,
  Series,
  StoredCalendar,
  StoredEvent,
  SubscriptionFeedError,
  Version,
} from "./calendar.ts";
import { CountdownsGroup } from "./countdowns.ts";
import { DeparturePreparationGroup } from "./departure-preparation.ts";
import { DinnersGroup, MealsGroup } from "./dinners.ts";
import { DisplaysGroup } from "./displays.ts";
import {
  ConnectGoogleAccount,
  GoogleAccount,
  GoogleAuthorization,
  GoogleCalendarEntry,
  GoogleCallbackQuery,
  GoogleNotConfigured,
  GoogleRequestFailed,
  GoogleStatus,
  StartGoogleAuthorization,
} from "./google.ts";
import { DatabaseUnavailable, Health } from "./health.ts";
import { KitchenTimersGroup } from "./kitchen-timers.ts";
import { ListsGroup, ListTemplatesGroup } from "./lists.ts";
import { TaskRecognitionGroup } from "./task-recognition.ts";
import {
  PartOfDay,
  Task,
  TaskCompletion,
  TaskCompletionGuard,
  TaskDetails,
  TaskErrors,
  TaskOccurrenceQuery,
  TaskOrder,
  TaskRoutineQuery,
  TaskView,
  TaskViewDetails,
  VersionedTaskOccurrence,
  VersionedTaskRoutine,
} from "./tasks.ts";
import { WeatherGroup } from "./weather.ts";

/** System health endpoint. A failed database probe returns HTTP 503. */
export class SystemGroup extends HttpApiGroup.make("system").add(
  HttpApiEndpoint.get("health", "/api/health", {
    success: Health,
    error: DatabaseUnavailable.pipe(HttpApiSchema.status(503)),
  }),
) {}

const memberParams = { memberId: Id };

const calendarParams = { calendarId: Id };

const eventParams = { calendarId: Id, uid: Id };

const precondition = { version: Version };

const calendarSyncErrors = [
  ...CalendarErrors,
  SubscriptionFeedError.pipe(HttpApiSchema.status(422)),
  GoogleNotConfigured.pipe(HttpApiSchema.status(503)),
  CalendarFeedUnavailable.pipe(HttpApiSchema.status(500)),
] as const;

const ics = Schema.String.pipe(HttpApiSchema.asText({ contentType: "text/calendar" }));

/** Household member endpoints with version-checked updates and deletion. */
export class MembersGroup extends HttpApiGroup.make("members").add(
  HttpApiEndpoint.get("list", "/api/members", { success: Schema.Array(Member) }),
  HttpApiEndpoint.get("get", "/api/members/:memberId", {
    params: memberParams,
    success: Member,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.post("create", "/api/members", {
    payload: Schema.Struct({ id: Id, ...MemberDetails.fields }),
    success: Member.pipe(HttpApiSchema.status(201)),
    error: CalendarErrors,
  }),
  HttpApiEndpoint.put("update", "/api/members/:memberId", {
    params: memberParams,
    payload: Schema.Struct({ ...MemberDetails.fields, ...precondition }),
    success: Member,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/members/:memberId", {
    params: memberParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: CalendarErrors,
  }),
) {}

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

/** Browse provisioned private ICS aliases and create their subscriptions using stable alias IDs. */
export class IcsFeedAliasesGroup extends HttpApiGroup.make("icsFeedAliases").add(
  HttpApiEndpoint.get("list", "/api/ics-feed-aliases", {
    success: Schema.Array(IcsFeedAlias),
  }),
  HttpApiEndpoint.put("subscribe", "/api/ics-feed-aliases/:aliasId/subscription", {
    params: { aliasId: IcsFeedAliasId },
    payload: IcsFeedAliasSubscription,
    success: StoredCalendar,
    error: [
      ...CalendarErrors,
      SubscriptionFeedError.pipe(HttpApiSchema.status(422)),
      CalendarFeedUnavailable.pipe(HttpApiSchema.status(500)),
    ],
  }),
) {}

/** Series management, household travel, occurrence expansion and a streamed change feed. */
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
    payload: StoredEvent,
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
  HttpApiEndpoint.get("changes", "/api/changes", {
    success: HttpApiSchema.StreamSse({ data: Change, keepAlive: "15 seconds" }),
  }),
) {}

const googleErrors = [
  ...CalendarErrors,
  GoogleRequestFailed.pipe(HttpApiSchema.status(422)),
  GoogleNotConfigured.pipe(HttpApiSchema.status(503)),
] as const;

const accountParams = { accountId: Id };

/**
 * Google account connection and calendar discovery. The API has no authentication, so it must only be reachable by the household.
 * Refresh tokens are accepted but never returned.
 */
export class GoogleGroup extends HttpApiGroup.make("google").add(
  HttpApiEndpoint.get("status", "/api/google", { success: GoogleStatus }),
  HttpApiEndpoint.get("listAccounts", "/api/google/accounts", {
    success: Schema.Array(GoogleAccount),
  }),
  HttpApiEndpoint.post("connect", "/api/google/accounts", {
    payload: ConnectGoogleAccount,
    success: GoogleAccount.pipe(HttpApiSchema.status(201)),
    error: googleErrors,
  }),
  HttpApiEndpoint.delete("disconnect", "/api/google/accounts/:accountId", {
    params: accountParams,
    success: HttpApiSchema.NoContent,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get("listCalendars", "/api/google/accounts/:accountId/calendars", {
    params: accountParams,
    success: Schema.Array(GoogleCalendarEntry),
    error: googleErrors,
  }),
  HttpApiEndpoint.post("startAuthorization", "/api/google/oauth/start", {
    payload: StartGoogleAuthorization,
    success: GoogleAuthorization,
    error: googleErrors,
  }),
  HttpApiEndpoint.get("completeAuthorization", "/api/google/oauth/callback", {
    query: GoogleCallbackQuery,
    success: Schema.String.pipe(HttpApiSchema.asText({ contentType: "text/plain" })),
    error: googleErrors,
  }).annotate(HttpApi.RedactedNames, { query: ["code", "state", "error"] }),
) {}

const caldavErrors = [
  ...CalendarErrors,
  CalDavRequestFailed.pipe(HttpApiSchema.status(422)),
] as const;

/** CalDAV account connection and discovery. Passwords are write-only. */
export class CalDavGroup extends HttpApiGroup.make("caldav").add(
  HttpApiEndpoint.get("listAccounts", "/api/caldav/accounts", {
    success: Schema.Array(CalDavAccount),
  }),
  HttpApiEndpoint.post("connect", "/api/caldav/accounts", {
    payload: ConnectCalDavAccount,
    success: CalDavAccount.pipe(HttpApiSchema.status(201)),
    error: caldavErrors,
  }),
  HttpApiEndpoint.delete("disconnect", "/api/caldav/accounts/:accountId", {
    params: accountParams,
    success: HttpApiSchema.NoContent,
    error: CalendarErrors,
  }),
  HttpApiEndpoint.get("listCalendars", "/api/caldav/accounts/:accountId/calendars", {
    params: accountParams,
    success: Schema.Array(CalDavCalendar),
    error: caldavErrors,
  }),
) {}

const taskParams = { taskId: Id };

const viewParams = { viewId: Id };

const completionQuery = {
  timeZone: TimeZone,
  guard: Schema.optionalKey(
    Schema.fromJsonString(TaskCompletionGuard).annotate({
      description: "JSON object with observed task, slot, and actor versions and a retry ID.",
    }),
  ),
  expectedPersonalSlot: Schema.optionalKey(
    Id.annotate({
      description: "Require memberId to match this member's current personal completion slot.",
    }),
  ),
};

/** Task definitions, expanded occurrences, and completion writes. */
export class TasksGroup extends HttpApiGroup.make("tasks").add(
  HttpApiEndpoint.get("list", "/api/tasks", { success: Schema.Array(Task) }),
  HttpApiEndpoint.get("get", "/api/tasks/:taskId", {
    params: taskParams,
    success: Task,
    error: TaskErrors,
  }),
  HttpApiEndpoint.post("create", "/api/tasks", {
    payload: Schema.Struct({ id: Id, ...TaskDetails.fields }),
    success: Task.pipe(HttpApiSchema.status(201)),
    error: TaskErrors,
  }),
  HttpApiEndpoint.put("update", "/api/tasks/:taskId", {
    params: taskParams,
    payload: Schema.Struct({ ...TaskDetails.fields, ...precondition }),
    success: Task,
    error: TaskErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/tasks/:taskId", {
    params: taskParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: TaskErrors,
  }),
  HttpApiEndpoint.put("reorder", "/api/task-order", {
    payload: TaskOrder,
    success: HttpApiSchema.NoContent,
    error: TaskErrors,
  }),
  HttpApiEndpoint.get("occurrences", "/api/task-occurrences", {
    query: TaskOccurrenceQuery,
    success: Schema.Array(VersionedTaskOccurrence),
    error: TaskErrors,
  }),
  HttpApiEndpoint.get("routine", "/api/task-routine", {
    query: TaskRoutineQuery,
    success: VersionedTaskRoutine,
    error: TaskErrors,
  }),
  HttpApiEndpoint.put("complete", "/api/task-completions", {
    query: completionQuery,
    payload: TaskCompletion,
    success: TaskCompletion,
    error: TaskErrors,
  }),
  HttpApiEndpoint.delete("undo", "/api/task-completions", {
    query: {
      taskId: Id,
      occurrenceKey: Id,
      partOfDay: Schema.optionalKey(PartOfDay),
      memberId: Schema.optionalKey(Id),
      ...completionQuery,
    },
    success: HttpApiSchema.NoContent,
    error: TaskErrors,
  }),
) {}

/** Saved household task board views, including the two editable presets. */
export class TaskViewsGroup extends HttpApiGroup.make("taskViews").add(
  HttpApiEndpoint.get("list", "/api/task-views", { success: Schema.Array(TaskView) }),
  HttpApiEndpoint.post("create", "/api/task-views", {
    payload: Schema.Struct({ id: Id, ...TaskViewDetails.fields }),
    success: TaskView.pipe(HttpApiSchema.status(201)),
    error: TaskErrors,
  }),
  HttpApiEndpoint.put("update", "/api/task-views/:viewId", {
    params: viewParams,
    payload: Schema.Struct({ ...TaskViewDetails.fields, ...precondition }),
    success: TaskView,
    error: TaskErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/task-views/:viewId", {
    params: viewParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: TaskErrors,
  }),
) {}

/** Shared HTTP contract for the household server and its clients. */
export class FridgedoorApi extends HttpApi.make("fridgedoor").add(
  SystemGroup,
  MembersGroup,
  CalendarsGroup,
  IcsFeedAliasesGroup,
  EventsGroup,
  DeparturePreparationGroup,
  GoogleGroup,
  CalDavGroup,
  TasksGroup,
  TaskViewsGroup,
  TaskRecognitionGroup,
  ListsGroup,
  ListTemplatesGroup,
  DinnersGroup,
  MealsGroup,
  DisplaysGroup,
  CountdownsGroup,
  WeatherGroup,
  KitchenTimersGroup,
) {}
