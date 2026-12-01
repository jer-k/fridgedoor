import { Effect, Result, Schema } from "effect";
import { HttpClientRequest } from "effect/http";
import { GoogleAccessToken } from "./google-auth.ts";
import type { GoogleAuthError } from "./google-auth.ts";
import { googleErrorReasons, sendGoogleRequest } from "./google-http.ts";
import type { GoogleRequestOptions, GoogleResponse } from "./google-http.ts";

/** The Google Calendar API v3 base URL. */
export const googleCalendarApiUrl = "https://www.googleapis.com/calendar/v3";

/**
 * A Google Calendar failure with a diagnostic that omits tokens, secrets, calendar IDs and URLs.
 * `rateLimited`, `unavailable`, `network` and `timeout` are retryable. `retryAfterSeconds` echoes a Retry-After header.
 */
export class GoogleCalendarError extends Schema.TaggedError<
  GoogleCalendarError,
  { readonly brand: unique symbol }
>()("GoogleCalendarError", {
  kind: Schema.Literals([
    "revoked",
    "client",
    "auth",
    "forbidden",
    "notFound",
    "rateLimited",
    "unavailable",
    "http",
    "network",
    "timeout",
    "tooLarge",
    "destination",
    "redirect",
    "response",
    "storage",
  ]),
  message: Schema.String,
  retryAfterSeconds: Schema.optionalKey(Schema.Finite),
}) {}

/** Whether a later attempt may succeed without the user changing anything. */
export function isRetryableGoogleError(error: GoogleCalendarError): boolean {
  return ["rateLimited", "unavailable", "network", "timeout"].includes(error.kind);
}

/** Google Calendar API options. `apiUrl` replaces the API base for tests. */
export interface GoogleApiOptions extends GoogleRequestOptions {
  readonly apiUrl?: string;
  readonly pageSize?: number;
  readonly maxPages?: number;
}

const calendarError = (
  kind: GoogleCalendarError["kind"],
  message: string,
  retryAfterSeconds?: number,
) =>
  new GoogleCalendarError(
    retryAfterSeconds === undefined ? { kind, message } : { kind, message, retryAfterSeconds },
  );

const fromAuthError = (error: GoogleAuthError) =>
  calendarError(
    error.kind === "code" || error.kind === "scope" ? "auth" : error.kind,
    error.message,
  );

const rateLimitReasons = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);

/** Map a non-success Calendar API status to a typed failure. */
export function googleStatusError(response: GoogleResponse): GoogleCalendarError {
  const { status, retryAfterSeconds } = response;
  const reasons = googleErrorReasons(response.body);

  if (status === 429 || (status === 403 && reasons.some((reason) => rateLimitReasons.has(reason))))
    return calendarError("rateLimited", "Google Calendar rate limit exceeded", retryAfterSeconds);

  if (status >= 500)
    return calendarError(
      "unavailable",
      `Google Calendar returned HTTP ${status}`,
      retryAfterSeconds,
    );

  if (status === 401)
    return calendarError("auth", "Google Calendar rejected the account's access token");

  if (status === 403)
    return calendarError("forbidden", "The Google account cannot read this calendar");

  if (status === 404)
    return calendarError("notFound", "Google Calendar could not find the calendar");

  return calendarError("http", `Google Calendar returned HTTP ${status}`);
}

/** Send an authorized Calendar API GET. A 401 invalidates the access token and retries once. */
export const googleGet = Effect.fn(function* (
  url: string,
  params: ReadonlyArray<readonly [string, string]>,
  options: GoogleRequestOptions,
) {
  const credentials = yield* GoogleAccessToken;

  const attempt = Effect.gen(function* () {
    const token = yield* credentials.get.pipe(Effect.mapError(fromAuthError));

    const request = HttpClientRequest.get(url).pipe(
      HttpClientRequest.acceptJson,
      HttpClientRequest.setUrlParams(params),
      HttpClientRequest.bearerToken(token),
    );

    const response = yield* sendGoogleRequest(request, options, calendarError);

    return { token, response };
  });

  const first = yield* attempt;

  if (first.response.status !== 401) return first.response;

  yield* credentials.invalidate(first.token);

  return (yield* attempt).response;
});

/** A decoding failure for an otherwise successful Calendar API response. */
export const unreadable = () =>
  calendarError("response", "Google Calendar returned an unreadable response");

const CalendarListPage = Schema.Struct({
  items: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        summary: Schema.optionalKey(Schema.String),
        summaryOverride: Schema.optionalKey(Schema.String),
        timeZone: Schema.optionalKey(Schema.String),
        backgroundColor: Schema.optionalKey(Schema.String),
        accessRole: Schema.optionalKey(Schema.String),
        primary: Schema.optionalKey(Schema.Boolean),
        deleted: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  ),
  nextPageToken: Schema.optionalKey(Schema.String),
});

const decodeCalendarListPage = Schema.decodeUnknownResult(CalendarListPage);

/** One calendar in the account's calendar list. The primary calendar's ID is the account's email address. */
export interface GoogleCalendarListEntry {
  readonly id: string;
  readonly summary: string;
  readonly timeZone: string | null;
  readonly colour: string | null;
  readonly accessRole: string | null;
  readonly primary: boolean;
}

/** Page through `calendarList.list` for the account behind GoogleAccessToken. */
export const listCalendars = Effect.fn(function* (options: GoogleApiOptions = {}) {
  const url = `${options.apiUrl ?? googleCalendarApiUrl}/users/me/calendarList`;
  const entries: GoogleCalendarListEntry[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < (options.maxPages ?? 100); page++) {
    const params: Array<readonly [string, string]> = [["maxResults", "250"]];

    if (pageToken !== undefined) params.push(["pageToken", pageToken]);

    const response = yield* googleGet(url, params, options);

    if (response.status !== 200) return yield* googleStatusError(response);

    const decoded = decodeCalendarListPage(response.body);

    if (Result.isFailure(decoded)) return yield* unreadable();

    for (const item of decoded.success.items ?? []) {
      if (item.deleted === true) continue;

      entries.push({
        id: item.id,
        summary: item.summaryOverride ?? item.summary ?? item.id,
        timeZone: item.timeZone ?? null,
        colour: item.backgroundColor ?? null,
        accessRole: item.accessRole ?? null,
        primary: item.primary === true,
      });
    }

    pageToken = decoded.success.nextPageToken;

    if (pageToken === undefined) return entries;
  }

  return yield* calendarError("tooLarge", "Google calendar list exceeded the page limit");
});

const GoogleTime = Schema.Struct({
  date: Schema.optionalKey(Schema.String),
  dateTime: Schema.optionalKey(Schema.String),
  timeZone: Schema.optionalKey(Schema.String),
});

/** The fields of a Google Calendar event resource that sync reads. Other fields are ignored. */
export const GoogleEvent = Schema.Struct({
  id: Schema.String,
  status: Schema.optionalKey(Schema.String),
  etag: Schema.optionalKey(Schema.String),
  iCalUID: Schema.optionalKey(Schema.String),
  summary: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  transparency: Schema.optionalKey(Schema.String),
  start: Schema.optionalKey(GoogleTime),
  end: Schema.optionalKey(GoogleTime),
  originalStartTime: Schema.optionalKey(GoogleTime),
  recurringEventId: Schema.optionalKey(Schema.String),
  recurrence: Schema.optionalKey(Schema.Array(Schema.String)),
});

/** A decoded Google Calendar event resource. */
export type GoogleEvent = typeof GoogleEvent.Type;

const EventsPage = Schema.Struct({
  timeZone: Schema.optionalKey(Schema.String),
  items: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  nextPageToken: Schema.optionalKey(Schema.String),
  nextSyncToken: Schema.optionalKey(Schema.String),
});

const decodeEventsPage = Schema.decodeUnknownResult(EventsPage);

const decodeEvent = Schema.decodeUnknownResult(GoogleEvent);

const decodeEventId = Schema.decodeUnknownResult(Schema.Struct({ id: Schema.String }));

/**
 * Every change since a sync token, or the complete event set when `full` is true.
 * Skipped items are reported by Google event ID, or null when the ID is missing or invalid.
 */
export interface GoogleEventChanges {
  readonly full: boolean;
  readonly events: ReadonlyArray<GoogleEvent>;
  readonly skipped: ReadonlyArray<string | null>;
  readonly nextSyncToken: string;
  readonly timeZone: string | undefined;
}

/**
 * Page `events.list` with `singleEvents=false` and `showDeleted=true` to the end.
 * Returns `expired` for a 410 so the caller can run a full sync.
 */
export const listEventChanges = Effect.fn(function* (
  googleCalendarId: string,
  syncToken: string | undefined,
  options: GoogleApiOptions = {},
) {
  const url = `${options.apiUrl ?? googleCalendarApiUrl}/calendars/${encodeURIComponent(googleCalendarId)}/events`;
  const events: GoogleEvent[] = [];
  const skipped: Array<string | null> = [];
  let timeZone: string | undefined;
  let pageToken: string | undefined;

  for (let page = 0; page < (options.maxPages ?? 400); page++) {
    const params: Array<readonly [string, string]> = [
      ["singleEvents", "false"],
      ["showDeleted", "true"],
      ["maxResults", String(options.pageSize ?? 250)],
    ];

    if (syncToken !== undefined) params.push(["syncToken", syncToken]);

    if (pageToken !== undefined) params.push(["pageToken", pageToken]);

    const response = yield* googleGet(url, params, options);

    if (response.status === 410 && syncToken !== undefined) return "expired" as const;

    if (response.status !== 200) return yield* googleStatusError(response);

    const decoded = decodeEventsPage(response.body);

    if (Result.isFailure(decoded)) return yield* unreadable();

    const body = decoded.success;
    timeZone ??= body.timeZone;

    for (const item of body.items ?? []) {
      const event = decodeEvent(item);

      if (Result.isSuccess(event)) {
        events.push(event.success);
      } else {
        const id = decodeEventId(item);
        skipped.push(Result.isSuccess(id) ? id.success.id : null);
      }
    }

    pageToken = body.nextPageToken;

    if (pageToken !== undefined) continue;

    if (body.nextSyncToken === undefined) return yield* unreadable();

    return {
      full: syncToken === undefined,
      events,
      skipped,
      nextSyncToken: body.nextSyncToken,
      timeZone,
    } satisfies GoogleEventChanges;
  }

  return yield* calendarError("tooLarge", "Google Calendar events exceeded the page limit");
});
