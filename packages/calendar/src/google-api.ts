import { Effect, Result, Schema } from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpBody, HttpClientRequest } from "effect/http";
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
        dataOwner: Schema.optionalKey(Schema.String),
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
  readonly secondary: boolean;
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
        secondary: !item.primary && !!item.dataOwner?.trim(),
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

/** A single event publication or conditional change. A create uses a stable caller-supplied Google ID. */
export type GoogleMutation =
  | { readonly method: "POST"; readonly id: string; readonly fields: GoogleEventFields }
  | {
      readonly method: "PATCH";
      readonly series?: boolean;
      readonly instance?: InstanceTarget;
      readonly id: string;
      readonly etag: string;
      readonly fields: GoogleEventFields;
    }
  | {
      readonly method: "DELETE";
      readonly id: string;
      readonly etag: string;
      readonly series?: boolean;
      readonly instance?: InstanceTarget;
    };

/** The small set of writable Google fields. Both time boundaries are required. */
export interface GoogleEventFields {
  readonly recurrence?: ReadonlyArray<string>;
  readonly summary: string;
  readonly location: string;
  readonly description: string;
  readonly start: typeof GoogleTime.Type;
  readonly end: typeof GoogleTime.Type;
}

const createFingerprint = (fields: GoogleEventFields) =>
  Effect.gen(function* () {
    const digest = yield* Digest.Digest;
    const bytes = HttpBody.text(JSON.stringify(fields)).body;

    return Base64Url.encode(yield* digest.digest(Digest.sha256, bytes));
  }).pipe(Effect.provide(Digest.layerWebCrypto));

const WriteReceipt = Schema.Struct({
  ...GoogleEvent.fields,
  attendees: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  attendeesOmitted: Schema.optionalKey(Schema.Boolean),
  eventType: Schema.optionalKey(Schema.String),
  locked: Schema.optionalKey(Schema.Boolean),
  organizer: Schema.optionalKey(Schema.Struct({ self: Schema.optionalKey(Schema.Boolean) })),
  extendedProperties: Schema.optionalKey(
    Schema.Struct({
      private: Schema.optionalKey(
        Schema.Struct({ fridgedoorCreate: Schema.optionalKey(Schema.String) }),
      ),
    }),
  ),
});

const receipt = Schema.decodeUnknownResult(WriteReceipt);

const writable = (event: typeof WriteReceipt.Type) =>
  event.status !== "cancelled" &&
  !event.locked &&
  !event.attendeesOmitted &&
  !event.attendees?.length &&
  event.organizer?.self === true &&
  (event.eventType === undefined || event.eventType === "default");

interface InstanceTarget {
  readonly masterId: string;
  readonly masterEtag: string;
  readonly originalStart: string;
}

const master = (event: typeof WriteReceipt.Type, series: boolean) =>
  writable(event) &&
  event.recurringEventId === undefined &&
  event.originalStartTime === undefined &&
  (series
    ? event.recurrence?.length === 1 && /^RRULE:[^\r\n]+$/i.test(event.recurrence[0] ?? "")
    : !event.recurrence?.length);

/** Check the unexpanded provider inventory, including exceptions that could not be imported. */
const soleMaster = Effect.fn(function* (
  url: string,
  current: GoogleEvent,
  options: GoogleApiOptions,
) {
  if (!current.iCalUID) return false;

  const response = yield* googleGet(
    url,
    [
      ["iCalUID", current.iCalUID],
      ["singleEvents", "false"],
      ["showDeleted", "true"],
      ["maxResults", "2"],
    ],
    options,
  );

  if (response.status !== 200) return yield* googleStatusError(response);
  const page = decodeEventsPage(response.body);

  if (Result.isFailure(page)) return yield* unreadable();

  if (page.success.nextPageToken !== undefined || page.success.items?.length !== 1) return false;

  const only = decodeEvent(page.success.items[0]);

  return (
    Result.isSuccess(only) && only.success.id === current.id && only.success.etag === current.etag
  );
});

/** Clear the opposite nested fields when a PATCH changes the date representation. */
const patchTime = (old: GoogleEvent["start"], next: typeof GoogleTime.Type) => {
  if (next.date && old?.dateTime) return { ...next, dateTime: null, timeZone: null };

  if (next.dateTime && old?.date) return { ...next, date: null };

  return next;
};

function matchesInstance(event: typeof WriteReceipt.Type, target: InstanceTarget) {
  const start = event.originalStartTime;

  if (!start || event.recurringEventId !== target.masterId || event.recurrence?.length)
    return false;

  if (start.date !== undefined) return start.date === target.originalStart && !start.dateTime;

  try {
    return (
      !!start.dateTime && Temporal.Instant.from(start.dateTime).toString() === target.originalStart
    );
  } catch {
    return false;
  }
}

/** Resolve one provider-generated instance by original start. Reject ambiguous or partial responses. */
export const googleInstance = Effect.fn(function* (
  calendarId: string,
  target: InstanceTarget,
  options: GoogleApiOptions = {},
) {
  if (!/^[A-Za-z0-9_-]+$/.test(target.masterId)) return "unsupported" as const;
  const url = `${options.apiUrl ?? googleCalendarApiUrl}/calendars/${encodeURIComponent(calendarId)}/events/${target.masterId}/instances`;

  const response = yield* googleGet(
    url,
    [
      ["originalStart", target.originalStart],
      ["showDeleted", "true"],
    ],
    options,
  );

  if (response.status === 404 || response.status === 410) return "conflict" as const;

  if (response.status !== 200) return yield* googleStatusError(response);
  const page = decodeEventsPage(response.body);

  if (Result.isFailure(page)) return yield* unreadable();

  if (page.success.nextPageToken || page.success.items?.length !== 1) return "conflict" as const;
  const result = receipt(page.success.items[0]);

  if (Result.isFailure(result)) return yield* unreadable();
  const event = result.success;

  if (!matchesInstance(event, target) || event.status === "cancelled") return "conflict" as const;

  if (!writable(event) || !event.etag || event.id === target.masterId)
    return "unsupported" as const;

  return { id: event.id, etag: event.etag, instance: target };
});

const readForWrite = Effect.fn(function* (url: string, id: string, options: GoogleApiOptions) {
  const response = yield* googleGet(url, [], options);

  if (response.status === 410 || response.status === 404) return "conflict" as const;

  if (response.status !== 200) return yield* googleStatusError(response);
  const decoded = receipt(response.body);

  if (Result.isFailure(decoded) || decoded.success.id !== id) return yield* unreadable();

  return decoded.success;
});

/** Publish exactly one request. Reconcile an insert collision by checking the original private receipt. */
export const mutateGoogleEvent = Effect.fn(function* (
  calendarId: string,
  mutation: GoogleMutation,
  options: GoogleApiOptions = {},
) {
  const url = `${options.apiUrl ?? googleCalendarApiUrl}/calendars/${encodeURIComponent(calendarId)}/events`;
  const { id, method } = mutation;

  if (!(method === "POST" ? /^[a-v0-9]{5,1024}$/ : /^[A-Za-z0-9_-]+$/).test(id))
    return "unsupported" as const;
  const item = `${url}/${id}`;
  let request: HttpClientRequest.HttpClientRequest;
  let fingerprint: string | undefined;

  if (method === "POST") {
    fingerprint = yield* createFingerprint(mutation.fields);
    request = HttpClientRequest.post(url).pipe(
      HttpClientRequest.bodyJsonUnsafe({
        ...mutation.fields,
        id,
        extendedProperties: { private: { fridgedoorCreate: fingerprint } },
      }),
    );
  } else {
    if (mutation.instance) {
      const { masterId, masterEtag } = mutation.instance;

      if (!/^[A-Za-z0-9_-]+$/.test(masterId)) return "unsupported" as const;
      const parent = yield* readForWrite(url + "/" + masterId, masterId, options);

      if (parent === "conflict" || parent.etag !== masterEtag) return "conflict" as const;

      if (!master(parent, true)) return "unsupported" as const;
    }

    const current = yield* readForWrite(item, id, options);

    if (current === "conflict" || current.etag !== mutation.etag) return "conflict" as const;

    const supported = mutation.instance
      ? writable(current) && matchesInstance(current, mutation.instance)
      : master(current, !!mutation.series);

    if (!supported || !/^"[^"\r\n]+"$/.test(mutation.etag)) return "unsupported" as const;

    if (mutation.series && !(yield* soleMaster(url, current, options)))
      return "unsupported" as const;

    const change =
      method === "DELETE"
        ? HttpClientRequest.delete(item)
        : HttpClientRequest.patch(item).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              ...mutation.fields,
              start: patchTime(current.start, mutation.fields.start),
              end: patchTime(current.end, mutation.fields.end),
            }),
          );

    request = HttpClientRequest.setHeader(change, "If-Match", mutation.etag);
  }

  const credentials = yield* GoogleAccessToken;
  const token = yield* credentials.get.pipe(Effect.mapError(fromAuthError));

  const response = yield* sendGoogleRequest(
    request.pipe(HttpClientRequest.acceptJson, HttpClientRequest.bearerToken(token)),
    options,
    calendarError,
  );

  if (method === "POST" && response.status === 409) {
    const current = yield* readForWrite(item, id, options);

    if (
      current === "conflict" ||
      !master(current, !!mutation.fields.recurrence) ||
      current.extendedProperties?.private?.fridgedoorCreate !== fingerprint
    )
      return "conflict" as const;

    return current;
  }

  if ([404, 409, 410, 412].includes(response.status)) return "conflict" as const;

  if (method === "DELETE" && response.status === 204) return "removed" as const;

  if (response.status !== 200 && response.status !== 201) return yield* googleStatusError(response);
  const result = receipt(response.body);

  if (Result.isFailure(result) || result.success.id !== id || !result.success.etag)
    return yield* unreadable();

  return result.success;
});
