import { Clock, Effect, Predicate, Result } from "effect";
import { parse } from "./ics.ts";
import { CalendarStore, RemoteMaster } from "./sql/index.ts";
import type { RemoteItem, RemotePlacement, SyncState } from "./sql/index.ts";
import { CalDavError, davUrl, requestDav } from "./caldav-http.ts";
import type { CalDavOptions } from "./caldav-http.ts";
import { namespaces, readSyncMetadata } from "./caldav-protocol.ts";
import {
  caldav,
  successfulStatus,
  child,
  children,
  dav,
  escapeXml,
  invalidResponse,
  multistatus,
  parseXml,
  property,
  status,
  value,
} from "./caldav-xml.ts";

/** CalDAV sync settings. Set the account base URL when the collection was discovered on a different origin. */
export interface CalDavSyncOptions extends CalDavOptions {
  readonly baseUrl?: string;
  readonly supportsSyncCollection?: boolean;
}

type DavEntry = NonNullable<Parameters<typeof property>[0]>;

const report = (
  original: string,
  href: string,
  body: string,
  options: CalDavOptions,
  depth?: "0" | "1",
  accepted: ReadonlyArray<number> = [207],
) => requestDav(original, href, "REPORT", depth, body, options, accepted);

const resourceUrl = (href: string, base: string) => {
  const resource = davUrl(href, base);

  if (resource?.origin !== davUrl(base)?.origin || resource === undefined) return undefined;

  resource.pathname = resource.pathname.replaceAll(/%[\da-f]{2}/gi, (escape: string) => {
    const character = String.fromCharCode(Number.parseInt(escape.slice(1), 16));

    return /^[a-z\d._~-]$/i.test(character) ? character : escape.toUpperCase();
  });

  return resource;
};

const resourceHref = (entry: DavEntry, base: string) => {
  const href = value(entry, dav, "href");

  return href === undefined ? undefined : resourceUrl(href, base);
};

const resourceStatus = (entry: DavEntry) => {
  const properties = children(entry, dav, "propstat").map(status);

  const codes =
    child(entry, dav, "status") === undefined ? properties : [status(entry), ...properties];

  if (codes.length === 0) return "failed";

  if (codes.every((code) => code === 404)) return "deleted";

  return codes.every(successfulStatus) ? "read" : "failed";
};

const etagOf = (entry: DavEntry) => property(entry, dav, "getetag")?.text.trim() || null;

const readDelta = Effect.fn(function* (
  original: string,
  href: string,
  initial: string | null,
  options: CalDavOptions,
) {
  const changed = new Map<string, string | null>();
  const removals = new Set<string>();
  const seen = new Set<string | null>([initial]);
  let cursor = initial;
  let collection = href;

  for (let page = 0; page < 1000; page++) {
    const response = yield* report(
      original,
      collection,
      `<d:sync-collection ${namespaces}>
      <d:sync-token>${escapeXml(cursor ?? "")}</d:sync-token>
      <d:sync-level>1</d:sync-level><d:prop><d:getetag/></d:prop>
      </d:sync-collection>`,
      options,
      "0",
      [207, 403, 409, 507],
    );

    collection = response.url;

    if (response.status === 403 || response.status === 409) {
      const root = yield* parseXml(response.text);

      if (
        root.uri === dav &&
        root.local === "error" &&
        child(root, dav, "valid-sync-token") !== undefined
      ) {
        return "expired" as const;
      }

      return yield* invalidResponse();
    }

    const root = yield* multistatus(response.text);
    const next = value(root, dav, "sync-token");

    if (next === undefined) return yield* invalidResponse();

    let truncated = response.status === 507;

    for (const entry of children(root, dav, "response")) {
      const id = resourceHref(entry, collection)?.href;

      if (status(entry) === 507 && id === resourceUrl(collection, collection)?.href) {
        truncated = true;
        continue;
      }

      const outcome = resourceStatus(entry);

      if (id === undefined || outcome === "failed") return yield* invalidResponse();

      if (outcome === "deleted") {
        removals.add(id);
        changed.delete(id);
      } else {
        changed.set(id, etagOf(entry));
        removals.delete(id);
      }
    }

    if (!truncated) return { collection, cursor: next, changed, removals };

    if (seen.has(next)) return yield* invalidResponse();

    seen.add(next);
    cursor = next;
  }

  return yield* new CalDavError({
    kind: "response",
    message: "CalDAV sync exceeded the page limit",
  });
});

const listResources = Effect.fn(function* (original: string, href: string, options: CalDavOptions) {
  const response = yield* report(
    original,
    href,
    `<c:calendar-query ${namespaces}>
    <d:prop><d:getetag/></d:prop>
    <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>
    </c:calendar-query>`,
    options,
    "1",
  );

  const root = yield* multistatus(response.text);
  const changed = new Map<string, string | null>();

  for (const entry of children(root, dav, "response")) {
    const id = resourceHref(entry, response.url)?.href;
    const outcome = resourceStatus(entry);

    if (id === undefined || outcome !== "read") return yield* invalidResponse();

    changed.set(id, etagOf(entry));
  }

  return { collection: response.url, cursor: null, changed, removals: new Set<string>() };
});

function resourceItem(
  id: string,
  etag: string | null,
  text: string | undefined,
): RemoteItem | undefined {
  if (text === undefined) return undefined;

  const document = Result.getOrUndefined(Result.try(() => Result.getOrUndefined(parse(text))));
  const master = document?.events[0];

  if (
    master === undefined ||
    document === undefined ||
    document.events.length !== 1 ||
    document.overrides.some(({ uid }) => uid !== master.uid)
  )
    return undefined;

  return {
    id,
    seriesId: id,
    etag,
    entry: RemoteMaster.make({
      event: master,
      overrides: document.overrides.map(({ override }) => override),
    }),
  };
}

const multiget = Effect.fn(function* (
  original: string,
  href: string,
  changed: ReadonlyMap<string, string | null>,
  options: CalDavOptions,
) {
  const upserts: RemoteItem[] = [];
  const skipped: (string | null)[] = [];
  const urls = [...changed.keys()];
  const requestedPath = (address: string) => davUrl(address)?.pathname ?? "";

  for (let start = 0; start < urls.length; start += 50) {
    const batch = urls.slice(start, start + 50);
    const pending = new Map(batch.map((id) => [requestedPath(id), id]));
    const hrefs = [...pending.keys()].map((path) => `<d:href>${escapeXml(path)}</d:href>`).join("");

    const response = yield* report(
      original,
      href,
      `<c:calendar-multiget ${namespaces}>
      <d:prop><d:getetag/><c:calendar-data/></d:prop>${hrefs}</c:calendar-multiget>`,
      options,
    );

    const root = yield* multistatus(response.text);

    for (const entry of children(root, dav, "response")) {
      const received = resourceHref(entry, response.url);
      const id = received === undefined ? undefined : pending.get(received.pathname);

      if (resourceStatus(entry) !== "read") return yield* invalidResponse();

      if (id === undefined) continue;

      pending.delete(requestedPath(id));

      const data = property(entry, caldav, "calendar-data");

      if (data === undefined) return yield* invalidResponse();

      const item = resourceItem(
        id,
        etagOf(entry) ?? changed.get(id) ?? null,
        data.children.length === 0 ? data.text : undefined,
      );

      if (item === undefined) skipped.push(id);
      else upserts.push(item);
    }

    if (pending.size > 0) return yield* invalidResponse();
  }

  return { upserts, skipped };
});

/** Fetch and map all changes without updating the mirror. Suitable for validating a new link before opening a transaction. */
export const fetchCalDavChanges = Effect.fn(function* (
  href: string,
  options: CalDavSyncOptions,
  state?: SyncState,
  mirror: ReadonlyArray<RemotePlacement> = [],
) {
  const original = options.baseUrl ?? href;

  const metadata =
    options.supportsSyncCollection === true
      ? { supportsSyncCollection: true, ctag: null }
      : yield* readSyncMetadata(original, href, options);

  const supportsSync = options.supportsSyncCollection ?? metadata.supportsSyncCollection;
  const ctag = supportsSync ? null : metadata.ctag;
  const previous = new Map(mirror.map(({ id, etag }) => [id, etag]));

  if (!supportsSync && state?.cursor == null && ctag !== null && state?.etag === ctag) {
    return {
      cursor: null,
      ctag,
      skipped: [],
      changes: { replace: false, upserts: [], removals: [] },
    };
  }

  const cursor = state?.cursor ?? null;
  const delta = supportsSync ? yield* readDelta(original, href, cursor, options) : undefined;

  const listing =
    delta === undefined
      ? yield* listResources(original, href, options)
      : delta === "expired" && cursor !== null
        ? yield* readDelta(original, href, null, options)
        : delta;

  if (listing === "expired") return yield* invalidResponse();

  const replace = supportsSync && (cursor === null || delta === "expired");
  const removals = listing.removals;

  if (!supportsSync) {
    for (const id of previous.keys()) {
      if (!listing.changed.has(id)) removals.add(id);
    }
  }

  if (!replace) {
    for (const [id, etag] of listing.changed) {
      if (etag !== null && previous.get(id) === etag) listing.changed.delete(id);
    }
  }

  const resources = yield* multiget(original, listing.collection, listing.changed, options);

  return {
    cursor: listing.cursor,
    ctag,
    skipped: resources.skipped,
    changes: {
      replace,
      upserts: resources.upserts,
      removals: [...removals],
    },
  };
});

const storageError = () =>
  new CalDavError({ kind: "storage", message: "Could not store the CalDAV sync result" });

const mapStorageErrors = {
  IcsError: storageError,
  RecurrenceError: storageError,
  SchemaError: storageError,
};

/** Apply the mapped events and new validators in one transaction. */
export const applyCalDavChanges = Effect.fn(function* (
  calendarId: string,
  version: string,
  stateVersion: string | null,
  fetched: Effect.Success<ReturnType<typeof fetchCalDavChanges>>,
) {
  const store = yield* CalendarStore;
  const now = yield* Clock.currentTimeMillis;

  const result = yield* store
    .applyRemoteChanges(
      calendarId,
      version,
      stateVersion,
      {
        cursor: fetched.cursor,
        etag: fetched.ctag,
        lastSyncAt: new Date(now).toISOString(),
        lastError: null,
        failureCount: 0,
      },
      fetched.changes,
    )
    .pipe(Effect.catchTags(mapStorageErrors));

  return { ...result, skipped: [...fetched.skipped, ...result.skipped] };
});

/** Fetch changes and return the effect that commits them or records a sync failure. */
export const prepareCalDavSync = Effect.fn(function* (
  calendarId: string,
  calendarHref: string,
  options: CalDavSyncOptions = {},
) {
  const store = yield* CalendarStore;
  const calendar = yield* store.getCalendar(calendarId);
  const state = yield* store.getSyncState(calendarId);
  const mirror = yield* store.listRemoteItems(calendarId);

  const fetched = yield* fetchCalDavChanges(calendarHref, options, state?.value, mirror).pipe(
    Effect.result,
  );

  return Effect.fromResult(fetched).pipe(
    Effect.flatMap((fetched) =>
      applyCalDavChanges(calendarId, calendar.version, state?.version ?? null, fetched),
    ),
    Effect.tapError((error) => {
      if (!Predicate.isTagged(error, "CalDavError")) return Effect.void;

      const old = state?.value;

      return store
        .applyRemoteChanges(calendarId, calendar.version, state?.version ?? null, {
          cursor: old?.cursor ?? null,
          etag: old?.etag ?? null,
          lastSyncAt: old?.lastSyncAt ?? null,
          lastError: error.message,
          failureCount: Math.min((old?.failureCount ?? 0) + 1, 2_147_483_647),
        })
        .pipe(Effect.catchTags(mapStorageErrors));
    }),
  );
});

/** Sync one linked calendar, preserving its prior events and token if a request fails. */
export const syncCalDavCalendar = (...args: Parameters<typeof prepareCalDavSync>) =>
  prepareCalDavSync(...args).pipe(Effect.flatten);
