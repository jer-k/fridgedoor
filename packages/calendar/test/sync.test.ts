import { SqliteClient } from "@effect/sql-sqlite-node";
import { assert, layer } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import { CalendarStore } from "../src/sql/index.ts";
import { applyIcsFeed, IcsFeedError } from "../src/sync.ts";
import { calendar } from "../src/testing.ts";

const source = "https://school.example.test/cal";

const intermediate = "https://redirect.example.test/";

const handoff =
  "https://redirect.example.test/private/feed?scope=school&channel=events&channel=events";

const target = "https://cdn.example.test/export?key=music%2Cclub%3Bparents%26staff";

const access = "https://school.example.test/schedule?token=synthetic-test";

function wrappedLinks(address: string) {
  const encoded = encodeURIComponent(address);
  const json = JSON.stringify({ url: address }).replaceAll("/", "\\/");

  const variants = [
    encoded.replaceAll("%2F", "/"),
    encoded.replaceAll("%3A", ":").replaceAll("%3D", "=").replaceAll("%26", "&"),
    encoded.replace("%2F", "/"),
    encoded.replace("%2F%2F", "%2F/"),
    encodeURIComponent(encoded),
    json,
    encodeURIComponent(json),
    encodeURIComponent(encodeURIComponent(json)),
  ];

  return variants.map(
    (variant) => `https://portal.example.test/?a=${variant}&b=https://public.example.test/`,
  );
}

const eventLines = (uid: string, ...properties: string[]) =>
  ["BEGIN:VEVENT", `UID:${uid}`, "DTSTART:20260102T093000Z", ...properties, "END:VEVENT"].join(
    "\r\n",
  );

const snapshot = (...entries: string[]) => ({
  kind: "snapshot" as const,
  text: [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Test//EN",
    ...entries,
    "END:VCALENDAR",
    "",
  ].join("\r\n"),
  configuredUrl: source,
  redirectUrls: [intermediate, handoff, access],
  validators: { effectiveUrl: target, etag: null, lastModified: null },
});

const storeLayer = CalendarStore.layerMigrated().pipe(
  Layer.provide(SqliteClient.layer({ filename: ":memory:" })),
);

layer(storeLayer)((it) => {
  it.effect(
    "protects complete alias references and credential tokens while retaining common path words",
    () =>
      Effect.gen(function* () {
        const googleToken = "synthetic-g7b81k9";
        const declaredToken = "synthetic+custom.k4f";
        const signature = "synthetic-signature-v69";
        const configuredUrl = `https://calendar.google.test/calendar/ical/synthetic%40example.test/private-${googleToken}/basic.ics`;
        const relative = "/published/archive/basic.ics?view=calendar&channel=family&channel=family";

        const extraQuery =
          "/published/archive/basic.ics?channel=family&view=calendar&extra=notes&channel=family";

        const incomplete = "/published/archive/basic.ics?view=calendar&channel=family&extra=notes";
        const redirect = `https://redirect.example.test${relative}`;
        const effectiveUrl = `https://provider.example.test/published/2/synthetic-cloud-n6b45?sig=${signature}`;

        const customPath =
          "/vendor/opaque-alias-ref/download.ics?token=1&key=family&view=left+right";

        const custom = `https://custom.example.test:8443${customPath}`;
        const schemeLess = `custom.example.test:8443${customPath.replace("+", "%2B")}&extra=notes`;
        const otherLink = `https://other.example.test${extraQuery}`;
        const otherSchemeLess = `other.example.test:8443${customPath}`;
        const title = "Review 1 family calendar and the published basic.ics notes";

        const description = [
          otherLink,
          incomplete,
          incomplete.replaceAll("&", "&amp;"),
          otherSchemeLess,
          custom.replace("+", "%2D"),
        ].join(" ");

        const options = { privateAddress: { tokens: [Redacted.make(declaredToken)] } };
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const { version } = yield* store.createCalendar(calendar({ id }));

        const privateSnapshot = (...entries: string[]) => ({
          ...snapshot(...entries),
          configuredUrl,
          redirectUrls: [redirect, custom],
          validators: { effectiveUrl, etag: null, lastModified: null },
        });

        yield* applyIcsFeed(
          id,
          version,
          null,
          privateSnapshot(
            "X-REFERENCE:calendar published basic.ics",
            `X-UNRELATED:${otherLink}`,
            `X-UNRELATED-ENCODED:${encodeURIComponent(otherLink)}`,
            `X-PRIVATE-PATH:${extraQuery}`,
            `X-PRIVATE-CUSTOM:${schemeLess}`,
            `X-PRIVATE-URL:${effectiveUrl}`,
            `X-PRIVATE-TOKEN:${googleToken}`,
            eventLines("alias", `SUMMARY:${title}`, `DESCRIPTION:${description}`),
          ),
          options,
        );

        const original = yield* store.getEvent(id, "alias");
        const current = yield* store.getCalendar(id);
        const state = yield* store.getSyncState(id);
        const exported = (yield* store.exportIcs(id)).replace(/\r?\n[ \t]/g, "");

        assert.equal(original.value.event.title, title);
        assert.isTrue(original.value.event.description === description);
        assert.include(exported, "X-REFERENCE:calendar published basic.ics");
        assert.isTrue(exported.includes(`X-UNRELATED:${otherLink}`));
        assert.isTrue(exported.includes(`X-UNRELATED-ENCODED:${encodeURIComponent(otherLink)}`));
        assert.notMatch(exported, /X-PRIVATE-/);

        for (const value of [
          configuredUrl,
          redirect,
          relative,
          encodeURIComponent(relative),
          relative.replaceAll("&", "&amp;"),
          schemeLess.replaceAll("&", "&amp;"),
          encodeURIComponent(relative.replaceAll("&", "&amp;")),
          encodeURIComponent(relative.replaceAll("&", "\\u0026")),
          relative.slice(1),
          encodeURIComponent(relative.slice(1)),
          extraQuery,
          encodeURIComponent(extraQuery),
          `https://redirect.example.test${extraQuery}`,
          `https://bookmark.example.test/view#${encodeURIComponent(`https://redirect.example.test${extraQuery}`)}`,
          "//redirect.example.test" + relative,
          "//redirect.example.test" + extraQuery,
          schemeLess,
          `${schemeLess}&next=https://other.example.test/details`,
          `custom.example.test:8443${customPath}`,
          custom.replace("https:", "http:"),
          customPath.replace("+", "%2B"),
          custom.replace("+", "%20"),
          customPath.replace("+", "%20"),
          `<br>${relative}`,
          `Link:${relative}`,
          `Item,${relative}`,
          `https://portal.example.test/?next=${encodeURIComponent(relative)}&page=2`,
          `?next=${relative}`,
          `https://portal.example.test/?next=${relative}`,
          encodeURIComponent(schemeLess),
          effectiveUrl,
          googleToken,
          `private-${googleToken}`,
          signature,
          "synthetic-cloud-n6b45",
          declaredToken,
        ]) {
          const rejected = yield* applyIcsFeed(
            id,
            current.version,
            state,
            privateSnapshot(eventLines("alias", `DESCRIPTION:Open (${value}).`)),
            options,
          ).pipe(Effect.flip);

          assert.instanceOf(rejected, IcsFeedError);
          assert.equal(rejected.message, "Feed events contain the subscription address");
          assert.deepEqual(yield* store.getEvent(id, "alias"), original);
        }
      }),
  );

  it.effect("preserves complete URLs that only share a prefix with a feed or redirect", () =>
    Effect.gen(function* () {
      const store = yield* CalendarStore;
      const id = SecureRandom.uuidV4Unsafe();
      const { version } = yield* store.createCalendar(calendar({ id }));

      const description = [
        "/private/feed?scope=school&channel=events&channel=events",
        "synthetic-test",
        `${source}endar/event/5`,
        `${source}/event/5`,
        `${source}%20trip`,
        "https://school.example.test/Cal",
        "https://school.example.test:444/cal",
        `${intermediate}#/event/5`,
        `${intermediate}meetings`,
        `${intermediate}?view=school`,
        `${intermediate}?next=https://public.example.test/event/5`,
        "https://redirect.example.test.attendees.test/",
        `${target}s`,
        target.replace("%26", "&"),
        handoff.replace("&channel=events", ""),
        handoff.replace("scope=school", "scope=club"),
        handoff.replace("scope=school", "scope=club").replaceAll("&", "&amp;"),
        `${source}%2Fevent/5`,
        encodeURIComponent(`${source}/clubs`),
        ...wrappedLinks(`${source}endar/event/5`).filter((value) => !value.includes('"')),
        ...wrappedLinks(`${source}%20trip`).filter((value) => !value.includes('"')),
        `label%20${encodeURIComponent(`${source}%20trip`)}%20details`,
        `https://portal.example.test/archive/${source}endar/event/5`,
        `https://portal.example.test/archive/${encodeURIComponent(`${source}endar`)}/details`,
        `${source}/https://public.example.test/event/5`,
      ].join(" ");

      yield* applyIcsFeed(
        id,
        version,
        null,
        snapshot(eventLines("school-1", `DESCRIPTION:${description}`)),
      );

      const entry = yield* store.getEvent(id, "school-1");
      assert.equal(entry.value.event.description, description);
    }),
  );

  it.effect(
    "rejects whole feed references in event text and preserves the last stored snapshot",
    () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const { version } = yield* store.createCalendar(calendar({ id }));
        const uid = "school-2";
        yield* applyIcsFeed(id, version, null, snapshot(eventLines(uid, "SUMMARY:Saved event")));
        const original = yield* store.getEvent(id, uid);
        const current = yield* store.getCalendar(id);
        const state = yield* store.getSyncState(id);

        for (const description of [
          ...[source, access, handoff, target].flatMap((address) => {
            const encoded = encodeURIComponent(address);
            const next = "https://public.example.test/";

            return [
              ...wrappedLinks(address),
              `https://portal.example.test/#${address}&b=1`,
              `https://portal.example.test/?a=(${address})&b=1`,
              `https://portal.example.test/?a=${address};b=1`,
              `https://portal.example.test/?a=${encoded}&b=${next}`,
              `https://portal.example.test/?a=${encoded}&b=${encodeURIComponent(next)}`,
              `https://portal.example.test/#a=${encoded}&b=${next}`,
              `https://portal.example.test/?a=${address}&b=1`,
              `https://portal.example.test/#a=${address}&b=1`,
              `https://portal.example.test/?a=${address}&b=${next}`,
              `https://portal.example.test/?a=${address}&extra=1&b=${next}`,
              `x%7C${encoded}`,
              `x%3A${encoded}`,
              `https://portal.example.test/?state=${encodeURIComponent(JSON.stringify({ u: address }))}`,
              address.replace("https:", "http:"),
            ];
          }),
          `<a href="${handoff.replaceAll("&", "&amp;")}">Calendar</a>`,
          handoff.replaceAll("&", "&#38;"),
          handoff.replaceAll("&", "&#x26;"),
          handoff.replaceAll("&", "\\\\u0026").replaceAll("/", "\\\\u002f"),
          encodeURIComponent(handoff.replaceAll("&", "\\u0026")),
          encodeURIComponent(handoff.replaceAll("&", "\\u0026").replaceAll("/", "\\u002F")),
          `Open (${source}).`,
          `Open ${source}?view=school`,
          "Open 'WEBCALS://SCHOOL.EXAMPLE.TEST:443/cal/#details'",
          `Open <${intermediate}>`,
          "Open https://redirect.example.test/private/feed?channel=events&view=school&scope=school&channel=events",
          `Open ${target}&view=school`,
          `Open ${encodeURIComponent(target)}`,
          `Open label%20${encodeURIComponent(target)}%20details`,
          `Open https://bookmark.example.test/?url=${encodeURIComponent(target)}&folder=School`,
          `Open https://bookmark.example.test/?url=${source}`,
          `Open https://portal.example.test/archive/${source}?view=school`,
          `Open https://portal.example.test/archive/${encodeURIComponent(target)}/details`,
          `Open https://portal.example.test/archive/${target}&next=https://public.example.test/event/5`,
          `Open https://portal.example.test/reader#${encodeURIComponent(`${source}?view=school`)}`,
          `Open ${source}\\,https://public.example.test/event/5`,
          `Open https://public.example.test/event/5\\,${source}`,
          `Open ${target}\\,https://public.example.test/event/5`,
          "Open https://cdn.example.test/export?key=music\\,club\\;parents%26staff",
        ]) {
          const rejected = yield* applyIcsFeed(
            id,
            current.version,
            state,
            snapshot(eventLines(uid, `DESCRIPTION:${description}`)),
          ).pipe(Effect.flip);

          assert.instanceOf(rejected, IcsFeedError);
          assert.equal(rejected.message, "Feed events contain the subscription address");
          assert.deepEqual(yield* store.getEvent(id, uid), original);
          assert.deepEqual(yield* store.getSyncState(id), state);
        }
      }),
  );

  it.effect("filters nested extra fields while preserving neighboring metadata and links", () =>
    Effect.gen(function* () {
      const store = yield* CalendarStore;
      const id = SecureRandom.uuidV4Unsafe();
      const { version } = yield* store.createCalendar(calendar({ id }));

      yield* applyIcsFeed(
        id,
        version,
        null,
        snapshot(
          `X-LINK;X-FEED="${source}";X-KEEP=yes:${source}endar`,
          eventLines(
            "school-3",
            "SUMMARY:Safe event",
            `X-ALT-DESC;FMTTYPE=text/html:<a href="${handoff.replaceAll("&", "&amp;")}">Feed</a>`,
            `X-PUBLIC;FMTTYPE=text/html:<a href="${source}endar?month=1&amp;day=2">Public</a>`,
            "BEGIN:VALARM",
            "DESCRIPTION:Keep this alarm",
            "TRIGGER:-PT10M",
            `X-SOURCE:${intermediate}\\nSee the calendar details`,
            `X-EVENT-PAGE:${intermediate}event/5`,
            `X-REFERENCE:https://portal.example.test/reader#${encodeURIComponent(handoff + "&view=school")}`,
            "END:VALARM",
          ),
        ),
      );

      const exported = (yield* store.exportIcs(id)).replace(/\r?\n[ \t]/g, "");
      assert.include(exported, `X-LINK;X-KEEP=yes:${source}endar`);
      assert.include(exported, "DESCRIPTION:Keep this alarm");
      assert.include(exported, "X-PUBLIC");
      assert.include(exported, "endar?month=1&amp;day=2");
      assert.notInclude(exported, "X-ALT-DESC");
      assert.include(exported, `X-EVENT-PAGE:${intermediate}event/5`);
      assert.notMatch(exported, /X-FEED=|X-SOURCE:|X-REFERENCE:/);
    }),
  );

  it.effect(
    "checks matched overrides and standalone detached events without changing their identities",
    () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const { version } = yield* store.createCalendar(calendar({ id }));
        const uid = `${source}endar/event/7`;
        const recurrenceId = "RECURRENCE-ID:20260102T090000Z";
        const master = eventLines(uid, "RRULE:FREQ=DAILY;COUNT=2");
        const detached = eventLines(uid, recurrenceId, `LOCATION:${source}/entrance`);

        yield* applyIcsFeed(id, version, null, snapshot(detached));

        const original = yield* store.getEvent(id, uid);
        const current = yield* store.getCalendar(id);
        const state = yield* store.getSyncState(id);
        assert.equal(original.value.event.uid, uid);
        assert.equal(original.value.event.location, `${source}/entrance`);

        const unsafe = eventLines(uid, recurrenceId, `LOCATION:${intermediate}`);

        for (const entries of [
          [unsafe],
          [master, unsafe],
          [eventLines(`${source}?view=school`, recurrenceId)],
        ]) {
          const rejected = yield* applyIcsFeed(
            id,
            current.version,
            state,
            snapshot(...entries),
          ).pipe(Effect.flip);

          assert.instanceOf(rejected, IcsFeedError);
          assert.deepEqual(yield* store.getEvent(id, uid), original);
        }
      }),
  );
});
