import { googleCalendarApiUrl, refreshAccessToken } from "@fridgedoor/calendar/google";
import { GoogleAccount, GoogleCalendarEntry } from "@fridgedoor/domain/google";
import {
  type CalendarWrite,
  type GoogleCreate,
  type GoogleWriteAccess,
  type GoogleUpdate,
  StoredCalendar,
} from "@fridgedoor/domain/calendar";
import { ConfigProvider, Effect, Layer, Logger, Redacted, Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  type HttpClientResponse,
  HttpRouter,
} from "effect/http";
import { DatabaseSync } from "node:sqlite";
import { apiLayer } from "../../src/api.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";

export interface Destination {
  readonly calendarId: string;
  readonly linkId: string;
  readonly accountId: string;
  readonly accountUpdatedAt: string;
  readonly remoteId: string;
}

export interface TrialOptions {
  readonly database: string;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly transport: Layer.Layer<HttpClient.HttpClient>;
}

type TrialBody =
  | CalendarWrite
  | typeof GoogleCreate.Type
  | typeof GoogleWriteAccess.Type
  | typeof GoogleUpdate.Type
  | { readonly refreshToken: string };

const origin = "http://trial.invalid";

export function trialApp(
  options: TrialOptions,
  pin?: Destination,
  admin?: { readonly FRIDGEDOOR_ADMIN_EMAIL: string; readonly FRIDGEDOOR_ADMIN_PASSWORD: string },
) {
  const writePin = pin && {
    calendarId: pin.calendarId,
    linkId: pin.linkId,
    remoteId: pin.remoteId,
    accountId: pin.accountId,
    accountUpdatedAt: pin.accountUpdatedAt,
  };

  const manual = SyncScheduler.layer({
    concurrency: 1,
    start: () => Effect.void,
    reschedule: () => Effect.void,
  });

  const platform = Layer.mergeAll(
    layerUrl(options.database),
    manual,
    IcsFeedPolicyLive,
    options.transport,
  );

  const app = HttpRouter.toWebHandler(
    apiLayer(platform).pipe(
      Layer.provide(Logger.layer([])),
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({
            GOOGLE_CLIENT_ID: options.clientId,
            GOOGLE_CLIENT_SECRET: Redacted.value(options.clientSecret),
            ...admin,
            ...(writePin && { FRIDGEDOOR_GOOGLE_WRITE_PIN: JSON.stringify(writePin) }),
          }),
        ),
      ),
    ),
    { disableLogger: true },
  );

  const request = (
    path: string,
    method = "GET",
    data?: TrialBody,
    headers?: Record<string, string>,
  ) =>
    app.handler(
      new Request(origin + path, {
        method,
        ...(data !== undefined && {
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(data),
        }),
      }),
    );

  async function api<A>(path: string, schema: Schema.Decoder<A>, method = "GET", data?: TrialBody) {
    const response = await request(path, method, data);

    if (!response.ok) throw new Error("Unexpected trial response");

    return Schema.decodeUnknownSync(schema)(await response.json());
  }

  return { request, api, dispose: app.dispose };
}

export async function confirmDestination(
  app: ReturnType<typeof trialApp>,
  pin: Destination,
  zone: string,
) {
  const calendars = await app.api("/api/calendars", Schema.Array(StoredCalendar));
  const accounts = await app.api("/api/google/accounts", Schema.Array(GoogleAccount));
  const calendar = calendars[0];
  const account = accounts[0];

  if (
    calendars.length !== 1 ||
    accounts.length !== 1 ||
    !calendar?.googleWrites ||
    calendar.source !== "google" ||
    calendar.googleLinkId !== pin.linkId ||
    calendar.value.id !== pin.calendarId ||
    calendar.value.timeZone !== zone ||
    calendar.google?.calendarId !== pin.remoteId ||
    calendar.google.accountId !== pin.accountId ||
    account?.id !== pin.accountId ||
    account.updatedAt !== pin.accountUpdatedAt ||
    calendar.sync?.enabled !== false
  )
    throw new Error("Unexpected destination");

  const entries = await app.api(
    "/api/google/accounts/" + encodeURIComponent(pin.accountId) + "/calendars",
    Schema.Array(GoogleCalendarEntry),
  );

  const targets = entries.filter((entry) => entry.id === pin.remoteId);
  const target = targets[0];

  if (
    targets.length !== 1 ||
    !target ||
    target.primary ||
    !target.secondary ||
    target.accessRole !== "owner" ||
    target.timeZone !== zone
  )
    throw new Error("Expected an owned secondary calendar");
}

const remoteEvent = Schema.Struct({
  id: Schema.String,
  status: Schema.optionalKey(Schema.String),
  iCalUID: Schema.optionalKey(Schema.String),
  etag: Schema.optionalKey(Schema.String),
  summary: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  start: Schema.optionalKey(Schema.Struct({ dateTime: Schema.String })),
  end: Schema.optionalKey(Schema.Struct({ dateTime: Schema.String })),
  organizer: Schema.optionalKey(Schema.Struct({ self: Schema.Boolean })),
  attendees: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  attendeesOmitted: Schema.optionalKey(Schema.Boolean),
  locked: Schema.optionalKey(Schema.Boolean),
  eventType: Schema.optionalKey(Schema.String),
  recurrence: Schema.optionalKey(Schema.Array(Schema.String)),
  recurringEventId: Schema.optionalKey(Schema.String),
  extendedProperties: Schema.optionalKey(
    Schema.Struct({ private: Schema.Struct({ fridgedoorCreate: Schema.String }) }),
  ),
});

/** Private trials read each response inside the same redacted, time-limited request. */
export function googleProbe<A>(
  options: TrialOptions,
  pin: Destination,
  request: HttpClientRequest.HttpClientRequest,
  decode: (response: HttpClientResponse.HttpClientResponse) => Effect.Effect<A, unknown>,
) {
  const collection =
    googleCalendarApiUrl + "/calendars/" + encodeURIComponent(pin.remoteId) + "/events";

  const url = new URL(request.url);
  const target = url.origin + url.pathname;
  const resource = target.slice(collection.length);

  if (
    !target.startsWith(collection) ||
    !(
      (request.method === "POST" && resource === "") ||
      (request.method === "GET" && /^\/fd[0-9a-f]{32}(?:\/instances)?$/u.test(resource)) ||
      ((request.method === "PATCH" || request.method === "DELETE") &&
        /^\/fd[0-9a-f]{32}$/u.test(resource) &&
        request.headers["if-match"])
    )
  )
    throw new Error("Unexpected trial request");

  const readToken = () => {
    const db = new DatabaseSync(options.database, { readOnly: true });

    try {
      const rows = db
        .prepare(
          "SELECT refresh_token FROM fridgedoor_google_accounts WHERE id = ? AND updated_at = ?",
        )
        .all(pin.accountId, pin.accountUpdatedAt);

      if (rows.length !== 1) throw new Error("Expected one pinned account");

      return Redacted.make(Schema.decodeUnknownSync(Schema.String)(rows[0]?.["refresh_token"]));
    } finally {
      db.close();
    }
  };

  const refreshToken = readToken();

  const probe = Effect.gen(function* () {
    const grant = yield* refreshAccessToken({
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      refreshToken,
    });

    if (!grant.scopes?.includes("https://www.googleapis.com/auth/calendar.events"))
      return yield* Effect.fail("Missing write grant");

    const response = yield* HttpClient.execute(
      HttpClientRequest.bearerToken(request, grant.accessToken),
    );

    return yield* decode(response);
  });

  return Effect.runPromise(
    probe.pipe(
      Effect.provide(options.transport),
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
      Effect.provide(Logger.layer([])),
      Effect.timeout("12 seconds"),
      Effect.withTracerEnabled(false),
    ),
  );
}

export function observer(options: TrialOptions, pin: Destination, requestId: string) {
  const id = "fd" + requestId.replaceAll("-", "");

  const url =
    googleCalendarApiUrl + "/calendars/" + encodeURIComponent(pin.remoteId) + "/events/" + id;

  return async (patch?: {
    readonly etag: string;
    readonly summary: string;
    readonly end: { readonly dateTime: string; readonly timeZone: string };
  }) => {
    const request = patch
      ? HttpClientRequest.patch(url).pipe(
          HttpClientRequest.setHeader("If-Match", patch.etag),
          HttpClientRequest.bodyJsonUnsafe({ summary: patch.summary, end: patch.end }),
        )
      : HttpClientRequest.get(url);

    return googleProbe(options, pin, request, (response) =>
      Effect.gen(function* () {
        if (!patch && (response.status === 404 || response.status === 410)) return undefined;

        if (response.status !== 200) return yield* Effect.fail("Google request failed");
        const event = yield* Schema.decodeUnknownEffect(remoteEvent)(yield* response.json);

        if (event.id !== id) return yield* Effect.fail("Unexpected event");

        if (event.status === "cancelled" && !patch) return undefined;

        if (
          event.status === "cancelled" ||
          !event.iCalUID ||
          !event.organizer?.self ||
          event.attendees?.length ||
          event.attendeesOmitted ||
          event.locked ||
          event.recurringEventId ||
          event.recurrence?.length ||
          (event.eventType !== undefined && event.eventType !== "default") ||
          !event.extendedProperties?.private.fridgedoorCreate ||
          !event.etag ||
          !/^"[^"\r\n]+"$/u.test(event.etag)
        )
          return yield* Effect.fail("Unexpected appointment");

        return {
          uid: event.iCalUID,
          etag: event.etag,
          title: event.summary,
          location: event.location,
          description: event.description,
          start: event.start?.dateTime,
          end: event.end?.dateTime,
        };
      }),
    );
  };
}
