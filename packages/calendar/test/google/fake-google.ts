import { Effect, Layer, Predicate, Redacted, Schema } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { createHash, randomBytes } from "node:crypto";

export const fakeClientId = "fake-client.apps.googleusercontent.test";

export const fakeClientSecret = Redacted.make("fake-client-secret-value");

export const tokenHost = "oauth2.googleapis.com";

export const apiHost = "www.googleapis.com";

export type GoogleTimeJson = {
  readonly date?: string;
  readonly dateTime?: string;
  readonly timeZone?: string;
};

export type GoogleEventJson = {
  readonly id: string;
  readonly status?: string;
  readonly etag?: string;
  readonly iCalUID?: string;
  readonly summary?: string;
  readonly description?: string;
  readonly location?: string;
  readonly transparency?: string;
  readonly start?: GoogleTimeJson;
  readonly end?: GoogleTimeJson;
  readonly originalStartTime?: GoogleTimeJson;
  readonly recurringEventId?: string;
  readonly recurrence?: ReadonlyArray<string>;
  readonly extendedProperties?: Schema.Json;
  readonly organizer?: { readonly self: boolean };
  readonly attendees?: ReadonlyArray<{ readonly email: string }>;
};

type GoogleEventWire = Omit<GoogleEventJson, "recurrence"> & { readonly recurrence?: Schema.Json };

interface StoredEvent {
  readonly event: GoogleEventWire;
  readonly sequence: number;
}

interface FakeCalendar {
  readonly id: string;
  readonly summary: string;
  readonly timeZone: string;
  readonly primary: boolean;
  readonly secondary: boolean;
  readonly events: Map<string, StoredEvent>;
}

export interface Failure {
  readonly status: number;
  readonly reason?: string;
  readonly retryAfter?: string;
}

export interface RecordedRequest {
  readonly method: string;
  readonly host: string;
  readonly path: string;
  readonly params: URLSearchParams;
  readonly authorization: string | undefined;
  readonly body: string;
}

const json = (request: HttpClientRequest.HttpClientRequest, status: number, body: Schema.Json) =>
  HttpClientResponse.fromWeb(
    request,
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );

const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export const makeFakeGoogle = (onRequest?: (request: RecordedRequest) => void) => {
  const issued = new Set<string>();

  const token = (prefix: string) => {
    const value = `${prefix}-${randomBytes(12).toString("hex")}`;
    issued.add(value);

    return value;
  };

  const requests: RecordedRequest[] = [];
  const calendars = new Map<string, FakeCalendar>();
  const refreshTokens = new Map<string, { revoked: boolean }>();
  const accessTokens = new Set<string>();
  const codes = new Map<string, { challenge: string; redirectUri: string; scope: string }>();
  const instances = new Map<string, GoogleEventWire>();
  const syncTokens = new Map<string, number>();

  const failures: Array<{ readonly match: (path: string) => boolean; readonly failure: Failure }> =
    [];

  let sequence = 0;
  let loseWrite = false;
  let race = false;
  let skipRead = false;
  let accessRole = "owner";
  const committed: string[] = [];
  let pageSizeOverride: number | undefined;

  let grantedScope =
    "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly";

  let hold: Effect.Effect<void> = Effect.void;

  const issueSyncToken = () => {
    const value = token("sync");
    syncTokens.set(value, sequence);

    return value;
  };

  const tokenEndpoint = (request: HttpClientRequest.HttpClientRequest, form: URLSearchParams) => {
    if (form.get("client_id") !== fakeClientId) {
      return json(request, 401, { error: "invalid_client" });
    }

    if (form.get("client_secret") !== Redacted.value(fakeClientSecret)) {
      return json(request, 401, { error: "invalid_client" });
    }

    const access = token("access");

    if (form.get("grant_type") === "refresh_token") {
      const entry = refreshTokens.get(form.get("refresh_token") ?? "");

      if (entry === undefined || entry.revoked) {
        return json(request, 400, {
          error: "invalid_grant",
          error_description: "Token has been expired or revoked.",
        });
      }

      accessTokens.add(access);

      return json(request, 200, {
        access_token: access,
        expires_in: 3599,
        token_type: "Bearer",
        scope: grantedScope,
      });
    }

    if (form.get("grant_type") === "authorization_code") {
      const code = codes.get(form.get("code") ?? "");
      codes.delete(form.get("code") ?? "");

      if (
        code === undefined ||
        code.redirectUri !== form.get("redirect_uri") ||
        code.challenge !== s256(form.get("code_verifier") ?? "")
      ) {
        return json(request, 400, { error: "invalid_grant", error_description: "Bad Request" });
      }

      const refresh = token("refresh");
      refreshTokens.set(refresh, { revoked: false });
      accessTokens.add(access);

      return json(request, 200, {
        access_token: access,
        refresh_token: refresh,
        expires_in: 3599,
        token_type: "Bearer",
        scope: code.scope,
      });
    }

    return json(request, 400, { error: "unsupported_grant_type" });
  };

  const page = <A>(items: ReadonlyArray<A>, params: URLSearchParams) => {
    const size = pageSizeOverride ?? Number(params.get("maxResults") ?? "250");
    const offset = Number(params.get("pageToken")?.replace(/^page-/, "") ?? "0");
    const slice = items.slice(offset, offset + size);
    const next = offset + size < items.length ? `page-${offset + size}` : undefined;

    return { slice, next };
  };

  const apiEndpoint = (
    request: HttpClientRequest.HttpClientRequest,
    path: string,
    params: URLSearchParams,
    body: string,
  ) => {
    const bearer = request.headers["authorization"]?.replace(/^Bearer /, "");

    if (bearer === undefined || !accessTokens.has(bearer)) {
      return json(request, 401, { error: { code: 401, errors: [{ reason: "authError" }] } });
    }

    if (path === "/calendar/v3/users/me/calendarList") {
      const entries = [...calendars.values()].map((calendar) => ({
        kind: "calendar#calendarListEntry",
        id: calendar.id,
        summary: calendar.summary,
        timeZone: calendar.timeZone,
        backgroundColor: "#9fe1e7",
        accessRole,
        primary: calendar.primary,
        ...(calendar.secondary && { dataOwner: "secondary-owner@example.test" }),
      }));

      const { slice, next } = page(entries, params);

      return next === undefined
        ? json(request, 200, { items: slice })
        : json(request, 200, { items: slice, nextPageToken: next });
    }

    const match = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+)(\/instances)?)?$/.exec(
      path,
    );

    const calendar =
      match?.[1] === undefined ? undefined : calendars.get(decodeURIComponent(match[1]));

    if (calendar === undefined) {
      return json(request, 404, { error: { code: 404, errors: [{ reason: "notFound" }] } });
    }

    const id = match?.[2];
    const instanceKey = (target: string) => JSON.stringify([calendar.id, target]);

    const lookup = (target: string) =>
      calendar.events.get(target)?.event ?? instances.get(instanceKey(target));

    const current = id === undefined ? undefined : lookup(id);

    if (match?.[3] && request.method === "GET") {
      const original = params.get("originalStart");

      if (!id || !current?.recurrence) return json(request, 404, {});

      if (
        !original &&
        Array.isArray(current.recurrence) &&
        current.recurrence[0] === "RRULE:FREQ=DAILY;COUNT=3"
      ) {
        const { recurrence: _rule, ...master } = current;

        const shifted = (value: GoogleTimeJson | undefined, days: number) => {
          if (value?.date)
            return { date: Temporal.PlainDate.from(value.date).add({ days }).toString() };
          const zone = value?.timeZone ?? calendar.timeZone;

          return {
            dateTime: Temporal.Instant.from(value?.dateTime ?? "")
              .toZonedDateTimeISO(zone)
              .add({ days })
              .toInstant()
              .toString(),
            timeZone: zone,
          };
        };

        const items = [0, 1, 2].map((days) => {
          const start = shifted(master.start, days);
          const key = id + "_" + (start.date ?? start.dateTime).replaceAll(/[:-]/g, "");

          const generated = {
            ...master,
            id: key,
            recurringEventId: id,
            originalStartTime: start,
            start,
            end: shifted(master.end, days),
          };

          instances.set(instanceKey(key), generated);

          return calendar.events.get(key)?.event ?? generated;
        });

        return json(request, 200, { items });
      }

      if (!original) return json(request, 404, {});

      const saved: GoogleEventWire[] = [];

      for (const { event } of calendar.events.values()) {
        if (event.recurringEventId !== id || !event.originalStartTime) continue;
        const start = event.originalStartTime;

        if (
          (start.dateTime ? Temporal.Instant.from(start.dateTime).toString() : start.date) ===
          original
        )
          saved.push(event);
      }

      if (saved.length) return json(request, 200, { items: saved });
      const key = id + "_" + original.replaceAll(/[:-]/g, "");
      const { recurrence: _rule, ...base } = current;

      const start = current.start?.date
        ? { date: original }
        : { dateTime: original, timeZone: calendar.timeZone };

      const generated = { ...base, id: key, recurringEventId: id, originalStartTime: start, start };
      instances.set(instanceKey(key), generated);

      return json(request, 200, { items: [generated] });
    }

    if (request.method !== "GET") {
      if (
        !["writer", "owner"].includes(accessRole) ||
        !grantedScope.split(" ").includes("https://www.googleapis.com/auth/calendar.events")
      ) {
        return json(request, 403, {});
      }

      if (request.method === "POST" && id === undefined) {
        const input = Schema.decodeSync(
          Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
        )(body);

        const newId = Schema.decodeUnknownSync(Schema.String)(input["id"]);

        if (calendar.events.has(newId)) return json(request, 409, {});
        putEvent(calendar.id, {
          ...input,
          organizer: { self: true },
          id: newId,
          iCalUID: newId + "@google.com",
        });
        committed.push(newId);

        return json(request, 200, calendar.events.get(newId)?.event ?? {});
      }

      if (race && id && current) {
        race = false;
        putEvent(calendar.id, { ...current, summary: "Remote " + request.method });
      }

      if (!id || !current || current.status === "cancelled") return json(request, 404, {});

      if (request.headers["if-match"] !== lookup(id)?.etag) return json(request, 412, {});

      if (request.method === "DELETE") {
        if (current.recurrence)
          for (const { event } of calendar.events.values()) {
            if (event.recurringEventId === id) dropEvent(calendar.id, event.id);
          }

        cancelEvent(calendar.id, id);
        committed.push(id);

        return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
      }

      if (request.method !== "PATCH") return json(request, 405, {});

      const input = Schema.decodeSync(
        Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
      )(body);

      const patch = (key: "start" | "end") => {
        const next = input[key];

        if (next === undefined) return current[key];

        const values = Schema.decodeUnknownSync(
          Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
        )(next);

        return Object.fromEntries(
          Object.entries({ ...current[key], ...values }).filter((entry) => entry[1] !== null),
        );
      };

      const start = patch("start");
      const end = patch("end");

      if (
        !start ||
        !end ||
        [start, end].some((value) => value.date && (value.dateTime || value.timeZone))
      )
        return json(request, 400, {});
      putEvent(calendar.id, { ...current, ...input, id, start, end });
      committed.push(id);

      return json(request, 200, calendar.events.get(id)?.event ?? {});
    }

    if (id !== undefined) return current ? json(request, 200, current) : json(request, 404, {});

    if (skipRead) {
      skipRead = false;

      return json(request, 503, {});
    }

    const syncToken = params.get("syncToken");
    const since = syncToken === null ? undefined : syncTokens.get(syncToken);

    if (syncToken !== null && since === undefined) {
      return json(request, 410, { error: { code: 410, errors: [{ reason: "fullSyncRequired" }] } });
    }

    const uid = params.get("iCalUID");

    const all = [...calendar.events.values()]
      .filter(({ event }) => uid === null || event.iCalUID === uid)
      .filter((stored) =>
        since === undefined
          ? params.get("showDeleted") === "true" || stored.event.status !== "cancelled"
          : stored.sequence > since,
      )
      .sort((a, b) => a.sequence - b.sequence)
      .map(({ event }) => event);

    const { slice, next } = page(all, params);

    const base = {
      kind: "calendar#events",
      summary: calendar.summary,
      timeZone: calendar.timeZone,
      items: slice,
    };

    return next === undefined
      ? json(request, 200, { ...base, nextSyncToken: issueSyncToken() })
      : json(request, 200, { ...base, nextPageToken: next });
  };

  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      yield* hold;

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? new TextDecoder().decode(request.body.body)
        : "";

      const recorded = {
        method: request.method,
        host: url.host,
        path: url.pathname,
        params: url.searchParams,
        authorization: request.headers["authorization"],
        body,
      };

      requests.push(recorded);
      onRequest?.(recorded);

      const index = failures.findIndex(({ match }) => match(url.pathname));
      const failure = index === -1 ? undefined : failures.splice(index, 1)[0]?.failure;

      if (failure !== undefined) {
        if (failure.status === 0) {
          return yield* new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, cause: "Fake network error" }),
          });
        }

        return HttpClientResponse.fromWeb(
          request,
          new Response(
            JSON.stringify({
              error: {
                code: failure.status,
                errors: failure.reason === undefined ? [] : [{ reason: failure.reason }],
              },
            }),
            {
              status: failure.status,
              headers:
                failure.retryAfter === undefined
                  ? { "content-type": "application/json" }
                  : { "content-type": "application/json", "retry-after": failure.retryAfter },
            },
          ),
        );
      }

      if (url.host === tokenHost && url.pathname === "/token") {
        return tokenEndpoint(request, new URLSearchParams(body));
      }

      if (url.host === apiHost) {
        const before = committed.length;
        const response = apiEndpoint(request, url.pathname, url.searchParams, body);

        if (loseWrite && committed.length > before) {
          loseWrite = false;

          return yield* new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, cause: "Lost write response" }),
          });
        }

        return response;
      }

      return yield* new HttpClientError.HttpClientError({
        reason: new HttpClientError.TransportError({ request, cause: "Unknown fake host" }),
      });
    }),
  );

  const addCalendar = (
    id: string,
    fields: { summary?: string; timeZone?: string; primary?: boolean; secondary?: boolean } = {},
  ) => {
    calendars.set(id, {
      id,
      summary: fields.summary ?? id,
      timeZone: fields.timeZone ?? "America/Los_Angeles",
      primary: fields.primary ?? false,
      secondary: fields.secondary ?? !fields.primary,
      events: new Map(),
    });
  };

  const putEvent = (calendarId: string, event: GoogleEventWire) => {
    const calendar = calendars.get(calendarId);

    if (calendar === undefined) throw new Error(`Unknown fake calendar ${calendarId}`);
    sequence++;
    calendar.events.set(event.id, { event: { ...event, etag: `"etag-${sequence}"` }, sequence });
  };

  const cancelEvent = (calendarId: string, id: string) => {
    const previous =
      calendars.get(calendarId)?.events.get(id)?.event ??
      instances.get(JSON.stringify([calendarId, id]));

    putEvent(
      calendarId,
      previous?.recurringEventId === undefined || previous.originalStartTime === undefined
        ? { id, status: "cancelled" }
        : {
            id,
            status: "cancelled",
            recurringEventId: previous.recurringEventId,
            originalStartTime: previous.originalStartTime,
          },
    );
  };

  const dropEvent = (calendarId: string, id: string) => {
    calendars.get(calendarId)?.events.delete(id);
  };

  return {
    client,
    dropEvent,
    layer: Layer.succeed(HttpClient.HttpClient, client),
    requests,
    committed,
    raceNextWrite: () => {
      race = true;
    },
    failList: () => {
      skipRead = true;
    },
    loseNextWrite: () => {
      loseWrite = true;
    },
    setRole: (role: string) => {
      accessRole = role;
    },
    snapshot: (id: string) =>
      Array.from(calendars.get(id)?.events.values() ?? [], (entry) => entry.event),
    addCalendar,
    putEvent,
    cancelEvent,
    issueRefreshToken: () => {
      const value = token("refresh");
      refreshTokens.set(value, { revoked: false });

      return Redacted.make(value);
    },
    revoke: (refreshToken: Redacted.Redacted<string>) => {
      refreshTokens.set(Redacted.value(refreshToken), { revoked: true });
    },
    expireAccessTokens: () => accessTokens.clear(),
    expireSyncTokens: () => syncTokens.clear(),
    authorize: (fields: { challenge: string; redirectUri: string; scope?: string }) => {
      const code = token("code");
      codes.set(code, {
        challenge: fields.challenge,
        redirectUri: fields.redirectUri,
        scope: fields.scope ?? grantedScope,
      });

      return code;
    },
    grantScope: (scope: string) => {
      grantedScope = scope;
    },
    failNext: (match: string | ((path: string) => boolean), failure: Failure) => {
      failures.push({
        match: Predicate.isString(match) ? (path) => path.endsWith(match) : match,
        failure,
      });
    },
    setPageSize: (size: number | undefined) => {
      pageSizeOverride = size;
    },
    holdRequests: (effect: Effect.Effect<void>) => {
      hold = effect;
    },
    secrets: () => [
      ...[...issued].filter((value) => !value.startsWith("sync-")),
      Redacted.value(fakeClientSecret),
    ],
  };
};

export type FakeGoogle = ReturnType<typeof makeFakeGoogle>;

export const timed = (dateTime: string, timeZone?: string): GoogleTimeJson =>
  timeZone === undefined ? { dateTime } : { dateTime, timeZone };

export const allDay = (date: string): GoogleTimeJson => ({ date });
