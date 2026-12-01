import { Effect } from "effect";
import { davUrl, requestDav } from "./caldav-http.ts";
import type { CalDavOptions } from "./caldav-http.ts";
import {
  apple,
  caldav,
  calendarServer,
  child,
  children,
  dav,
  invalidResponse,
  multistatus,
  property,
  value,
} from "./caldav-xml.ts";

/** A discovered VEVENT collection and its read-sync capabilities. */
export interface CalDavCalendar {
  readonly href: string;
  readonly displayName: string;
  readonly color: string | null;
  readonly supportsSyncCollection: boolean;
  readonly syncToken: string | null;
  readonly ctag: string | null;
}

/** DAV XML namespace declarations used in request bodies. */
export const namespaces = `xmlns:d="${dav}" xmlns:c="${caldav}" xmlns:a="${apple}" xmlns:s="${calendarServer}"`;

const syncProperties = "<d:supported-report-set/><d:sync-token/><s:getctag/>";

/** Ask for selected DAV properties on the resource or its immediate children. */
export const propfind = (
  original: string,
  address: string,
  depth: "0" | "1",
  props: string,
  options: CalDavOptions,
  accepted: ReadonlyArray<number> = [207],
) =>
  requestDav(
    original,
    address,
    "PROPFIND",
    depth,
    `<d:propfind ${namespaces}><d:prop>${props}</d:prop></d:propfind>`,
    options,
    accepted,
  );

type DavResponse = Parameters<typeof property>[0];

function syncMetadata(response: DavResponse) {
  const syncToken = property(response, dav, "sync-token")?.text.trim() || null;

  const reports = children(
    property(response, dav, "supported-report-set"),
    dav,
    "supported-report",
  );

  return {
    supportsSyncCollection:
      syncToken !== null ||
      reports.some(
        (report) => child(child(report, dav, "report"), dav, "sync-collection") !== undefined,
      ),
    syncToken,
    ctag: property(response, calendarServer, "getctag")?.text.trim() || null,
  };
}

const hrefOf = (response: DavResponse, base: string) => {
  const href = value(response, dav, "href");

  return href === undefined ? undefined : davUrl(href, base);
};

const collectionResponse = (root: NonNullable<DavResponse>, url: string) =>
  children(root, dav, "response").find((response) => {
    const href = hrefOf(response, url)?.href;

    return href === url || href === url.replace(/\/$/, "") || href === url + "/";
  });

/** Read sync support and a collection change tag via a depth-zero PROPFIND. */
export const readSyncMetadata = Effect.fn(function* (
  original: string,
  href: string,
  options: CalDavOptions,
) {
  const response = yield* propfind(original, href, "0", syncProperties, options);
  const root = yield* multistatus(response.text);
  const collection = collectionResponse(root, response.url);

  if (collection === undefined) return yield* invalidResponse();

  return syncMetadata(collection);
});

/** Discover a principal, calendar home, and VEVENT collections from an HTTP(S) CalDAV endpoint. */
export const discoverCalendars = Effect.fn(function* (
  baseUrl: string,
  options: CalDavOptions = {},
) {
  const base = davUrl(baseUrl);

  if (base === undefined) return yield* invalidResponse();

  const principalProperty = "<d:current-user-principal/>";

  const wellKnown = yield* propfind(
    base.href,
    base.origin + "/.well-known/caldav",
    "0",
    principalProperty,
    options,
    [207, 404, 405, 501],
  );

  const principalResponse =
    wellKnown.status === 207
      ? wellKnown
      : yield* propfind(base.href, base.href, "0", principalProperty, options);

  const principalRoot = yield* multistatus(principalResponse.text);

  const principalHref = value(
    property(
      collectionResponse(principalRoot, principalResponse.url),
      dav,
      "current-user-principal",
    ),
    dav,
    "href",
  );

  const principal =
    principalHref === undefined ? undefined : davUrl(principalHref, principalResponse.url);

  if (principal === undefined) return yield* invalidResponse();

  const homeResponse = yield* propfind(
    base.href,
    principal.href,
    "0",
    "<c:calendar-home-set/>",
    options,
  );

  const homeRoot = yield* multistatus(homeResponse.text);

  const homes = children(
    property(collectionResponse(homeRoot, homeResponse.url), caldav, "calendar-home-set"),
    dav,
    "href",
  );

  if (homes.length === 0) return yield* invalidResponse();

  const calendars = new Map<string, CalDavCalendar>();

  for (const { text } of homes) {
    const home = davUrl(text.trim(), homeResponse.url);

    if (home === undefined) return yield* invalidResponse();

    const listing = yield* propfind(
      base.href,
      home.href,
      "1",
      "<d:resourcetype/><d:displayname/><a:calendar-color/><c:supported-calendar-component-set/>" +
        syncProperties,
      options,
    );

    const root = yield* multistatus(listing.text);

    for (const entry of children(root, dav, "response")) {
      if (child(property(entry, dav, "resourcetype"), caldav, "calendar") === undefined) continue;

      const supported = property(entry, caldav, "supported-calendar-component-set");

      if (
        supported !== undefined &&
        !children(supported, caldav, "comp").some(({ name }) => name === "VEVENT")
      )
        continue;

      const href = hrefOf(entry, listing.url);

      if (href === undefined) continue;

      calendars.set(href.href, {
        href: href.href,
        displayName: property(entry, dav, "displayname")?.text.trim() || href.pathname,
        color: property(entry, apple, "calendar-color")?.text.trim() || null,
        ...syncMetadata(entry),
      });
    }
  }

  return [...calendars.values()];
});
