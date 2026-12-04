import { assert, it } from "@effect/vitest";
import { Effect, Redacted } from "effect";
import { CalDavCredentials, discoverCalendars } from "../../src/caldav.ts";
import { parseXml } from "../../src/caldav-xml.ts";
import { basicHeader, makeFakeCalDav, partition, password, username } from "./fake-caldav.ts";

const credentials = CalDavCredentials.layerBasic(username, Redacted.make(password));

const discover = (
  server: ReturnType<typeof makeFakeCalDav>,
  options?: Parameters<typeof discoverCalendars>[1],
) => discoverCalendars(server.base, options).pipe(Effect.provide([server.layer, credentials]));

it.effect("discovers VEVENT collections and sends iCloud credentials to an HTTPS partition", () =>
  Effect.gen(function* () {
    const fake = makeFakeCalDav({ icloud: true });
    const checked: string[] = [];

    const calendars = yield* discover(fake, {
      preset: "icloud",
      allowDestination: (url) =>
        Effect.sync(() => {
          checked.push(url);

          return true;
        }),
    });

    assert.deepEqual(
      checked,
      fake.requests.map(({ url }) => url.href),
    );
    assert.deepEqual(calendars, [
      {
        href: fake.collection,
        displayName: "Family & friends",
        color: "#FFAABBFF",
        supportsSyncCollection: true,
        ctag: "tag-0",
        syncToken: "token-0",
      },
    ]);
    assert.isTrue(
      fake.requests.every(
        ({ method, authorization, redirect }) =>
          method === "PROPFIND" && authorization === basicHeader && redirect === "manual",
      ),
    );
    assert.equal(fake.requests[1]?.url.origin, partition);
  }),
);

it.effect("uses the configured DAV path when the well-known path is missing", () =>
  Effect.gen(function* () {
    const fake = makeFakeCalDav({ sync: false });
    fake.respondOnce(
      ({ url }) => url.pathname.startsWith("/.well-known"),
      new Response(null, { status: 404 }),
    );

    const calendars = yield* discoverCalendars(fake.base + "/dav/").pipe(
      Effect.provide([fake.layer, credentials]),
    );

    assert.equal(calendars[0]?.href, fake.collection);
    assert.isFalse(calendars[0]?.supportsSyncCollection);
    assert.equal(fake.requests[1]?.url.pathname, "/dav/");
  }),
);

it.effect("strips authorization from foreign origins and HTTPS downgrades", () =>
  Effect.gen(function* () {
    for (const { icloud, destination } of [
      { icloud: false, destination: "https://other.example.test/dav/" },
      { icloud: false, destination: "https://p07-caldav.icloud.com/dav/" },
      { icloud: true, destination: "https://p07-caldav.icloud.com.other.example.test/dav/" },
      { icloud: true, destination: "http://p07-caldav.icloud.com/dav/" },
    ]) {
      const fake = makeFakeCalDav({ icloud });

      fake.respondOnce(
        ({ url }) => url.pathname.startsWith("/.well-known"),
        Response.redirect(destination, 307),
      );
      const failure = yield* discover(fake, icloud ? { preset: "icloud" } : {}).pipe(Effect.flip);

      assert.equal(failure.kind, "unauthorized");
      assert.equal(fake.requests[0]?.authorization, basicHeader);
      assert.isNull(fake.requests[1]?.authorization);

      if (icloud) assert.include(failure.message, "app-specific password");
    }
  }),
);

it.effect("checks a redirected destination before sending a request", () =>
  Effect.gen(function* () {
    const fake = makeFakeCalDav({ icloud: true });

    const failure = yield* discover(fake, {
      preset: "icloud",
      allowDestination: (url) => Effect.succeed(!url.startsWith(partition)),
    }).pipe(Effect.flip);

    assert.equal(failure.kind, "destination");
    assert.lengthOf(fake.requests, 1);
  }),
);

it.effect("rejects malformed XML and large decoded bodies", () =>
  Effect.gen(function* () {
    for (const [xml, maxBytes, expected] of [
      ['<w:multistatus xmlns:w="DAV:"><w:response></w:multistatus>', 1000, "response"],
      ["<x>" + "é".repeat(100) + "</x>", 128, "tooLarge"],
    ] as const) {
      const fake = makeFakeCalDav();
      fake.respondOnce(() => true, new Response(xml, { status: 207 }));
      const failure = yield* discover(fake, { maxBytes }).pipe(Effect.flip);

      assert.equal(failure.kind, expected);
    }
  }),
);

it.effect("rejects an unused DTD in a valid DAV multistatus", () =>
  Effect.gen(function* () {
    const xml = '<w:multistatus xmlns:w="DAV:"/>';

    assert.equal((yield* parseXml(xml)).local, "multistatus");

    const failure = yield* parseXml(
      '<!DOCTYPE w:multistatus [<!ENTITY unused "text">]>' + xml,
    ).pipe(Effect.flip);

    assert.equal(failure.kind, "response");
  }),
);

it.effect("accepts 64 XML levels and rejects the next level", () =>
  Effect.gen(function* () {
    const multistatusAtDepth = (depth: number) =>
      '<w:multistatus xmlns:w="DAV:">' +
      "<w:response>".repeat(depth - 1) +
      "</w:response>".repeat(depth - 1) +
      "</w:multistatus>";

    assert.equal((yield* parseXml(multistatusAtDepth(64))).local, "multistatus");
    assert.equal((yield* parseXml(multistatusAtDepth(65)).pipe(Effect.flip)).kind, "response");
  }),
);
