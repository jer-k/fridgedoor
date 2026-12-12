import { Clock, Effect, Predicate, Redacted, Result, Schema, Stream } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, Url } from "effect/http";
import { CalendarStore } from "./sql/index.ts";
import type { SyncState, Versioned } from "./sql/index.ts";

/** Limits for an entire fetch, including all redirect hops and the decoded body. */
export interface IcsFeedOptions {
  readonly maxBytes: number;
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly checkDestination?: (url: string) => Effect.Effect<void, IcsFeedError>;
  /** Keep addresses and validators out of persisted state. Supply any other credentials that may be echoed by the feed. */
  readonly privateAddress?: { readonly tokens: ReadonlyArray<Redacted.Redacted<string>> };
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
  readonly search: string;
  readonly searchParams: Iterable<readonly [string, string]>;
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

const referenceToken = /[^\s<>"`]+/gu;

/** A scheme separator can mix literal, percent-encoded and JSON-escaped slashes. */
const referenceStart =
  /(?:https?|webcals?)((?::|%(?:25)?3a)(?:(?:%(?:25)?5c)?(?:\/|%(?:25)?2f)|%(?:25)?5cu002f){2})/giu;

/** Interpret HTML and JSON separators only when checking for copied feed references. */
const referenceDelimiters = (value: string) =>
  value
    .replace(/&(?:amp|#0*38|#x0*26);/giu, "&")
    .replace(/\\u0026/giu, "&")
    .replace(/\\(?:u002f|\/)/giu, "/");

const listSeparator = /(?:[,;]|%(?:09|0[ad]|20|2c|3b))$/iu;

const relativeReference =
  /(?:(?<=:)(?!\/\/)|(?<=^|[\s<>=,;("'`[{]))(?:(?:[\p{L}\p{N}._~%-]+|\[[\da-f:.]+\])(?::\d{1,5})?)?\/[^\s<>"`]+/giu;

const encodedRelativeReference =
  /(?<=^|[\s<>=,;:("'`[{])(?:[\p{L}\p{N}._~%-]+(?::\d{1,5})?)?%2f[^\s<>"`&]+/giu;

const credentialParameter =
  /^(?:access[_-]?token|auth[_-]?token|token|api[_-]?key|key|secret|sig|signature|x-amz-signature|x-goog-signature)$/iu;

const queryCredential = /^(?:(?=.{12,}$)(?=.*[\d+/_~=])[A-Za-z0-9.+/_~=-]+|[A-Za-z]{24,})$/u;

const googlePrivatePath = /^\/calendar\/ical\/[^/]+\/(private-([^/]+))\/basic\.ics\/?$/u;

const icloudPublishedPath = /^\/published\/2\/([^/]+)\/?$/u;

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

const pathSegments = (url: FeedUrl) => trimUrlSuffix(url.pathname, "/").split("/").map(decodedUrl);

const referencePath = (url: FeedUrl) => JSON.stringify([url.host, pathSegments(url)]);

const relativePath = (url: FeedUrl) => JSON.stringify(pathSegments(url));

function queryParameters(url: FeedUrl, literalPlus: boolean): FeedUrl["searchParams"] {
  if (!literalPlus || !url.search.includes("+")) return url.searchParams;

  const query: FeedUrl = Result.getOrThrow(
    Url.fromString(url.search.replaceAll("+", "%2B"), "https://feed.invalid"),
  );

  return query.searchParams;
}

function countParameters(url: FeedUrl, literalPlus: boolean) {
  const counts = new Map<string, number>();

  for (const pair of queryParameters(url, literalPlus)) {
    const key = JSON.stringify(pair);

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return counts;
}

interface FeedReference {
  readonly parameters: ReadonlyArray<readonly [string, number]>;
  readonly literalParameters: ReadonlyArray<readonly [string, number]> | undefined;
  readonly bareOrigin: boolean;
}

function addReference(index: Map<string, FeedReference[]>, path: string, reference: FeedReference) {
  const entries = index.get(path);

  if (entries === undefined) index.set(path, [reference]);
  else entries.push(reference);
}

function matchesQuery(
  url: FeedUrl,
  references: ReadonlyArray<FeedReference> | undefined,
  compareLiteralPlus: boolean,
  partialQuery = false,
) {
  if (references === undefined) return false;

  const parameters = countParameters(url, false);

  const literal =
    compareLiteralPlus && url.search.includes("+") ? countParameters(url, true) : undefined;

  return references.some(({ bareOrigin, parameters: required, literalParameters }) => {
    if (bareOrigin) return !partialQuery && parameters.size === 0 && url.hash === "";

    if (required.every(([pair, count]) => (parameters.get(pair) ?? 0) >= count)) return true;

    if (literal === undefined && literalParameters === undefined) return false;

    return (literalParameters ?? required).every(
      ([pair, count]) => ((literal ?? parameters).get(pair) ?? 0) >= count,
    );
  });
}

/** Decode only the wrapper layers signalled by the scheme, preserving escapes in the feed itself. */
function referenceText(token: string, start: RegExpExecArray) {
  if (start[1] === "://") return token;

  const [firstField = ""] = token.split("&", 1);
  const encoded = /%(?:25)?3f/iu.test(firstField) ? token : firstField;
  const slash = encoded.indexOf("/", start[0].length);
  const segment = slash < 0 ? encoded : encoded.slice(0, slash);
  const path = segment.slice(start[0].length);
  const escapedComponent = /%(?:25)?(?:2f|3f)/iu.test(path) && !/[?#=]/u.test(path);
  const decoded = decodedUrl(escapedComponent ? segment : encoded);
  const unwrapped = start[0].includes("%25") ? decodedUrl(decoded) : decoded;
  const [candidate = ""] = referenceDelimiters(unwrapped).split(/[\s<>"`]/u, 1);

  return candidate;
}

/** Check a raw parameter before the enclosing link's next field or closing parenthesis. */
function rawParameter(token: string, start: RegExpExecArray, candidate: string) {
  if (start[1] !== "://" || !/[=#(]/u.test(token.charAt(start.index - 1))) return undefined;

  const boundary = candidate.search(/\)&|;|[?&]/u);

  if (boundary < 0) return undefined;

  if (candidate[boundary] !== "?") return candidate.slice(0, boundary);

  const end = candidate.search(/\)&|;/u);

  return end < 0 ? undefined : candidate.slice(0, end);
}

/** Scan the outer URL and disjoint inner references without cutting decoded query parameters. */
function tokenHasReference(
  token: string,
  matches: (candidate: string, partialQuery?: boolean) => boolean,
) {
  const starts = token.matchAll(referenceStart);
  const first = starts.next().value;

  if (first === undefined) return false;

  const full = referenceText(token.slice(first.index), first);
  const path = rawParameter(token, first, full);

  if (matches(full) || (path !== undefined && matches(path))) return true;

  let previous = first;

  for (const start of starts) {
    const segment = token.slice(previous.index, start.index);
    const candidate = referenceText(segment, previous);

    const parameter = rawParameter(token, previous, candidate);

    if (parameter !== undefined && matches(parameter)) return true;

    if (previous[1] !== "://" || listSeparator.test(segment) || candidate.includes("#")) {
      if (matches(candidate)) return true;
    } else {
      const query = candidate.indexOf("?");

      if (
        query !== -1 &&
        matches(candidate.slice(0, Math.max(query, candidate.lastIndexOf("&"))), true)
      ) {
        return true;
      }
    }

    previous = start;
  }

  if (previous === first) return false;

  const tail = referenceText(token.slice(previous.index), previous);
  const parameter = rawParameter(token, previous, tail);

  return matches(tail) || (parameter !== undefined && matches(parameter));
}

const literalPattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

function privateTokens(
  urls: ReadonlyArray<FeedUrl>,
  declared: ReadonlyArray<Redacted.Redacted<string>>,
) {
  const tokens = new Set(declared.map(Redacted.value));

  for (const url of urls) {
    const google = googlePrivatePath.exec(url.pathname);
    const icloud = icloudPublishedPath.exec(url.pathname);

    if (google !== null) {
      for (const token of google.slice(1)) tokens.add(decodedUrl(token));
    }

    if (icloud !== null) {
      for (const token of icloud.slice(1)) tokens.add(decodedUrl(token));
    }

    for (const [name, value] of queryParameters(url, true)) {
      if (credentialParameter.test(name) && queryCredential.test(value)) tokens.add(value);
    }
  }

  tokens.delete("");

  if (tokens.size === 0) return undefined;

  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])(?:${Array.from(tokens, literalPattern).join("|")})(?![\\p{L}\\p{N}_-])`,
    "u",
  );
}

/** Match complete feed paths with their required query parameters in any order. */
function feedReferences(
  urls: ReadonlyArray<string>,
  privateAddress?: IcsFeedOptions["privateAddress"],
) {
  const parsed: ReadonlyArray<FeedUrl> = urls.map((url) => Result.getOrThrow(Url.fromString(url)));
  const addresses = new Map<string, FeedReference[]>();
  const paths = privateAddress === undefined ? undefined : new Map<string, FeedReference[]>();
  const compareLiteralPlus = privateAddress !== undefined;

  for (const url of parsed) {
    const parameters = Array.from(countParameters(url, false));

    const reference = {
      parameters,
      literalParameters:
        compareLiteralPlus && url.search.includes("+")
          ? Array.from(countParameters(url, true))
          : undefined,
      bareOrigin: parameters.length === 0 && trimUrlSuffix(url.pathname, "/") === "",
    };

    addReference(addresses, referencePath(url), reference);

    if (paths !== undefined) addReference(paths, relativePath(url), reference);
  }

  const tokens =
    privateAddress === undefined ? undefined : privateTokens(parsed, privateAddress.tokens);

  const matchesAddress = (value: string, partialQuery = false) => {
    const url = parseReference(value);

    return (
      url !== undefined &&
      matchesQuery(url, addresses.get(referencePath(url)), compareLiteralPlus, partialQuery)
    );
  };

  const matches = (candidate: string, partialQuery = false) => {
    const trimmed = trimUrlSuffix(candidate, ".,;!?')]}");

    return (
      matchesAddress(candidate, partialQuery) ||
      (trimmed !== candidate && matchesAddress(trimmed, partialQuery))
    );
  };

  const matchesPath = (value: string) => {
    if (/^[a-z][a-z\d+.-]*:\/\//iu.test(value)) return false;

    if (value.startsWith("//")) {
      return matchesAddress(`https:${value}`) || matchesAddress(`http:${value}`);
    }

    if (
      !value.startsWith("/") &&
      (matchesAddress(`https://${value}`) || matchesAddress(`http://${value}`))
    )
      return true;

    if (/^[a-z][a-z\d+.-]*:/iu.test(value)) return false;

    const url: FeedUrl | undefined = Result.getOrUndefined(
      Url.fromString(value, "https://feed.invalid"),
    );

    return (
      url !== undefined && matchesQuery(url, paths?.get(relativePath(url)), compareLiteralPlus)
    );
  };

  const relativeMatch = (candidate: string, decode: (reference: string) => string) =>
    matchesPath(decode(candidate)) || matchesPath(decode(trimUrlSuffix(candidate, ".,;!?')]}")));

  return (value: string) => {
    const text = referenceDelimiters(
      value.replace(/\\([nN,;\\/])/g, (_, escaped: string) =>
        escaped === "n" || escaped === "N" ? "\n" : escaped,
      ),
    );

    for (const [token] of text.matchAll(referenceToken)) {
      if (tokenHasReference(token, matches)) return true;
    }

    if (paths !== undefined) {
      for (const [candidate] of text.matchAll(encodedRelativeReference)) {
        if (relativeMatch(candidate, (reference) => referenceDelimiters(decodedUrl(reference))))
          return true;
      }

      for (const [candidate] of text.matchAll(relativeReference)) {
        if (relativeMatch(candidate, (reference) => reference)) return true;
      }
    }

    if (tokens !== undefined) {
      const decoded = text.replace(/(?:%[\da-f]{2})+/giu, decodedUrl);

      return tokens.test(text) || tokens.test(decoded);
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
  options?: Pick<IcsFeedOptions, "privateAddress">,
) {
  const store = yield* CalendarStore;
  const time = yield* Clock.currentTimeMillis;

  const validators = options?.privateAddress
    ? undefined
    : response.kind === "snapshot"
      ? response.validators
      : previous?.value;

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
        ? feedReferences(
            [
              response.configuredUrl,
              response.validators.effectiveUrl,
              ...(response.redirectUrls ?? []),
            ],
            options?.privateAddress,
          )
        : undefined,
    )
    .pipe(
      Effect.catchIf(
        (error) =>
          !Predicate.isTagged(error, "SqlError") &&
          !Predicate.isTagged(error, "NotFound") &&
          !Predicate.isTagged(error, "StaleWrite"),
        (error) =>
          new IcsFeedError({
            kind: "parse",
            message:
              Predicate.isTagged(error, "IcsError") && error.reason === "feedReference"
                ? "Feed events contain the subscription address"
                : "Feed does not contain a valid iCalendar snapshot",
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
  const validators = options.privateAddress ? undefined : old;

  return yield* fetchIcsFeed(
    url,
    options,
    validators?.effectiveUrl == null
      ? undefined
      : {
          effectiveUrl: validators.effectiveUrl,
          etag: validators.etag,
          lastModified: validators.lastModified ?? null,
        },
  ).pipe(
    Effect.flatMap((response) =>
      applyIcsFeed(calendarId, calendar.version, previous, response, options),
    ),
    Effect.tapError((error) => {
      if (!Predicate.isTagged(error, "IcsFeedError")) return Effect.void;

      return store
        .applyIcsFeed(calendarId, calendar.version, previous?.version ?? null, {
          cursor: old?.cursor ?? null,
          etag: validators?.etag ?? null,
          effectiveUrl: validators?.effectiveUrl ?? null,
          lastModified: validators?.lastModified ?? null,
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
