import { Clock, Effect, Predicate, Result, Schema, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, Url } from "effect/http";
import { CalendarStore } from "./sql/index.ts";
import type { SyncState, Versioned } from "./sql/index.ts";

/** Limits for an entire fetch, including all redirect hops and the decoded body. */
export interface IcsFeedOptions {
  readonly maxBytes: number;
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly checkDestination?: (url: string) => Effect.Effect<void, IcsFeedError>;
}

/** HTTP validators from the last successful response. */
export interface IcsFeedValidators {
  readonly effectiveUrl: string;
  readonly etag: string | null;
  readonly lastModified: string | null;
}

/** A new snapshot with its validators, or confirmation that the stored snapshot is current. */
export type IcsFeedResponse =
  | {
      readonly kind: "snapshot";
      readonly text: string;
      readonly configuredUrl: string;
      readonly validators: IcsFeedValidators;
      /** Intermediate feed addresses used to strip private references from downloaded data. */
      readonly redirectUrls?: ReadonlyArray<string>;
    }
  | { readonly kind: "notModified" };

/** A safe diagnostic suitable for storing or exposing without disclosing the feed address. */
export class IcsFeedError extends Schema.TaggedError<
  IcsFeedError,
  { readonly brand: unique symbol }
>()("IcsFeedError", {
  kind: Schema.Literals([
    "url",
    "network",
    "destination",
    "http",
    "tooLarge",
    "timeout",
    "redirect",
    "parse",
    "storage",
  ]),
  message: Schema.String,
}) {}

const invalidUrl = () =>
  new IcsFeedError({
    kind: "url",
    message: "Expected an HTTP or HTTPS feed URL without credentials",
  });

interface FeedUrl {
  readonly href: string;
  readonly host: string;
  readonly pathname: string;
  readonly searchParams: Iterable<readonly [string, string]> & {
    readonly values: () => Iterable<string>;
  };
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
  hash: string;
}

const parseUrl = Effect.fn(function* (address: string, base?: string) {
  const url: FeedUrl = yield* Effect.fromResult(Url.fromString(address, base)).pipe(
    Effect.mapError(invalidUrl),
  );

  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== ""
  ) {
    return yield* invalidUrl();
  }

  url.hash = "";

  return url;
});

const parseFeedUrl = (address: string) =>
  parseUrl(address.trim().replace(/^webcals?:\/\//i, "https://"));

/** Convert webcal and webcals links to HTTPS and validate the resulting address. */
export const normalizeIcsFeedUrl = (address: string) =>
  parseFeedUrl(address).pipe(Effect.map((url) => url.href));

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

const download = Effect.fn(function* (
  url: string,
  maxBytes: number,
  validators: IcsFeedValidators | undefined,
) {
  const client = HttpClient.withScope(yield* HttpClient.HttpClient);
  const headers = new Map([["accept", "text/calendar"]]);

  if (validators?.etag != null) headers.set("if-none-match", validators.etag);

  if (validators?.lastModified != null) headers.set("if-modified-since", validators.lastModified);

  const response = yield* client.execute(HttpClientRequest.get(url, { headers }));

  if (response.status === 304 && headers.size > 1) {
    return { kind: "notModified" } as const;
  }

  if (redirectStatuses.has(response.status) && response.headers.location !== undefined) {
    return { kind: "redirect", location: response.headers.location } as const;
  }

  if (response.status !== 200) {
    return yield* new IcsFeedError({
      kind: "http",
      message: `Feed returned HTTP ${response.status}`,
    });
  }

  const tooLarge = () =>
    new IcsFeedError({ kind: "tooLarge", message: `Feed exceeds the ${maxBytes}-byte limit` });

  if (Number(response.headers["content-length"]) > maxBytes) return yield* tooLarge();

  let size = 0;

  const text = yield* response.stream.pipe(
    Stream.tap((chunk) => {
      size += chunk.byteLength;

      return size > maxBytes ? tooLarge() : Effect.void;
    }),
    Stream.decodeText(),
    Stream.runFold(
      () => "",
      (body, chunk) => body + chunk,
    ),
  );

  return {
    kind: "snapshot",
    text,
    validators: {
      effectiveUrl: url,
      etag: response.headers.etag ?? null,
      lastModified: response.headers["last-modified"] ?? null,
    },
  } as const;
}, Effect.scoped);

const networkError = () =>
  new IcsFeedError({ kind: "network", message: "Could not reach or read the feed" });

/**
 * Fetch a bounded ICS response through Effect HttpClient. Supply a transport
 * that surfaces redirects to the caller. Manual mode is set for FetchHttpClient.
 * Hosts can reject destinations before each request via checkDestination.
 */
export const fetchIcsFeed = Effect.fn(
  function* (address: string, options: IcsFeedOptions, validators?: IcsFeedValidators) {
    const configuredUrl = (yield* parseFeedUrl(address)).href;
    const redirectUrls: string[] = [];
    let url = configuredUrl;

    for (let hop = 0; ; hop++) {
      yield* options.checkDestination?.(url) ?? Effect.void;

      const response = yield* download(
        url,
        options.maxBytes,
        url === validators?.effectiveUrl ? validators : undefined,
      );

      if (response.kind === "snapshot") {
        const intermediates = redirectUrls.slice(0, -1);

        return {
          ...response,
          configuredUrl,
          ...(intermediates.length > 0 && { redirectUrls: intermediates }),
        } satisfies IcsFeedResponse;
      }

      if (response.kind === "notModified") return response;

      if (hop >= (options.maxRedirects ?? 5)) {
        return yield* new IcsFeedError({
          kind: "redirect",
          message: "Feed exceeded the redirect limit",
        });
      }

      url = (yield* parseUrl(response.location, url)).href;
      redirectUrls.push(url);
    }
  },
  (effect, _address, options, _validators?: IcsFeedValidators) =>
    effect.pipe(
      Effect.catchTag("HttpClientError", networkError),
      Effect.timeoutOrElse({
        duration: options.timeoutMs ?? 20_000,
        orElse: () => new IcsFeedError({ kind: "timeout", message: "Feed request timed out" }),
      }),
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
      Effect.withTracerEnabled(false),
    ),
);

const decodedUrl = (value: string) =>
  Result.getOrElse(
    Result.try(() => decodeURIComponent(value)),
    () => value,
  );

const plainReference = /(?<![\p{L}\p{N}_.+-])(?:https?|webcals?):\/\/[^\s<>"`]+/giu;

const encodedReference = /(?<![\p{L}\p{N}_.+-])(?:https?|webcals?)%3a%2f%2f[^\s<>"`&]+/giu;

function trimUrlSuffix(value: string, suffixCharacters: string) {
  let end = value.length;

  while (end > 0 && suffixCharacters.includes(value.charAt(end - 1))) end--;

  return value.slice(0, end);
}

function parseReference(candidate: string) {
  const url: FeedUrl | undefined = Result.getOrUndefined(
    Url.fromString(candidate.replace(/^webcals?:/i, "https:")),
  );

  return url?.username === "" && url.password === "" ? url : undefined;
}

function referenceKey(url: FeedUrl) {
  return JSON.stringify([
    url.protocol,
    url.host,
    trimUrlSuffix(url.pathname, "/").split("/").map(decodedUrl),
    Array.from(url.searchParams),
  ]);
}

/** Find complete references before decoding URL escapes so escaped path text cannot create a boundary. */
function feedReferences(urls: ReadonlyArray<string>) {
  const addresses = new Set(
    urls.map((url) => referenceKey(Result.getOrThrow(Url.fromString(url)))),
  );

  const matchesAddress = (value: string) => {
    if (!value.includes("://")) return false;

    const url = parseReference(value);

    return url !== undefined && addresses.has(referenceKey(url));
  };

  const matches = (candidate: string, decode: (reference: string) => string) => {
    const trimmed = trimUrlSuffix(candidate, ".,;!?')]}");
    const value = decode(candidate);
    const url = parseReference(value);

    if (url === undefined) return trimmed !== candidate && matchesAddress(decode(trimmed));

    return (
      addresses.has(referenceKey(url)) ||
      (trimmed !== candidate && matchesAddress(decode(trimmed))) ||
      Array.from(url.searchParams.values()).some(matchesAddress)
    );
  };

  return (value: string) => {
    const text = value.replace(/\\([nN,;\\])/g, (_, escaped: string) =>
      escaped === "n" || escaped === "N" ? "\n" : escaped,
    );

    for (const [candidate] of text.matchAll(encodedReference)) {
      if (matches(candidate, decodedUrl)) return true;
    }

    for (const [candidate] of text.matchAll(plainReference)) {
      if (matches(candidate, (reference) => reference)) return true;
    }

    return false;
  };
}

const storageError = () =>
  new IcsFeedError({ kind: "storage", message: "Could not store the feed sync result" });

/** Apply an already fetched snapshot or 304 and advance the last successful sync timestamp. */
export const applyIcsFeed = Effect.fn(function* (
  calendarId: string,
  calendarVersion: string,
  previous: Versioned<SyncState> | null,
  response: IcsFeedResponse,
) {
  const store = yield* CalendarStore;
  const time = yield* Clock.currentTimeMillis;
  const validators = response.kind === "snapshot" ? response.validators : previous?.value;

  return yield* store
    .applyIcsFeed(
      calendarId,
      calendarVersion,
      previous?.version ?? null,
      {
        cursor: previous?.value.cursor ?? null,
        etag: validators?.etag ?? null,
        effectiveUrl: validators?.effectiveUrl ?? null,
        lastModified: validators?.lastModified ?? null,
        lastSyncAt: new Date(time).toISOString(),
        lastError: null,
        failureCount: 0,
      },
      response.kind === "snapshot" ? response.text : undefined,
      response.kind === "snapshot"
        ? feedReferences([
            response.configuredUrl,
            response.validators.effectiveUrl,
            ...(response.redirectUrls ?? []),
          ])
        : undefined,
    )
    .pipe(
      Effect.catchIf(
        (error) =>
          !Predicate.isTagged(error, "SqlError") &&
          !Predicate.isTagged(error, "NotFound") &&
          !Predicate.isTagged(error, "StaleWrite"),
        () =>
          new IcsFeedError({
            kind: "parse",
            message: "Feed does not contain a valid iCalendar snapshot",
          }),
      ),
    );
});

/** Fetch and atomically apply a snapshot to an existing calendar. Record failed attempts without replacing events or validators. */
export const syncIcsFeed = Effect.fn(function* (
  calendarId: string,
  url: string,
  options: IcsFeedOptions,
) {
  const store = yield* CalendarStore;
  const calendar = yield* store.getCalendar(calendarId);
  const previous = yield* store.getSyncState(calendarId);
  const old = previous?.value;

  return yield* fetchIcsFeed(
    url,
    options,
    old?.effectiveUrl == null
      ? undefined
      : { effectiveUrl: old.effectiveUrl, etag: old.etag, lastModified: old.lastModified ?? null },
  ).pipe(
    Effect.flatMap((response) => applyIcsFeed(calendarId, calendar.version, previous, response)),
    Effect.tapError((error) => {
      if (!Predicate.isTagged(error, "IcsFeedError")) return Effect.void;

      return store
        .applyIcsFeed(calendarId, calendar.version, previous?.version ?? null, {
          cursor: old?.cursor ?? null,
          etag: old?.etag ?? null,
          effectiveUrl: old?.effectiveUrl ?? null,
          lastModified: old?.lastModified ?? null,
          lastSyncAt: old?.lastSyncAt ?? null,
          lastError: error.message,
          failureCount: Math.min((old?.failureCount ?? 0) + 1, 2_147_483_647),
        })
        .pipe(
          Effect.catchTags({
            IcsError: storageError,
            RecurrenceError: storageError,
            SchemaError: storageError,
          }),
        );
    }),
  );
});
