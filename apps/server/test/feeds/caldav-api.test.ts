import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, layer } from "@effect/vitest";
import { calendar, event } from "@fridgedoor/calendar/testing";
import {
  basicHeader,
  ics,
  makeFakeCalDav,
  password,
  username,
} from "@fridgedoor/calendar/testing/caldav";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { ReadOnlyCalendar } from "@fridgedoor/domain/calendar";
import { NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Logger, Redacted, Tracer } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { inspect } from "node:util";
import { apiLayer } from "../../src/api.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "sqlite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "pg", url: pgUrl }]),
];

describe.each(databases)("CalDAV API ($dialect)", ({ url }) => {
  const fake = makeFakeCalDav({ icloud: true });
  const logs: string[] = [];
  const spans: Tracer.Span[] = [];

  const server = HttpRouter.serve(apiLayer(NodeSyncScheduler), { disableListenLog: true }).pipe(
    Layer.provide([fake.layer, IcsFeedPolicyLive]),
    Layer.provideMerge(layerUrl(url, "caldav_api_calendar_")),
    Layer.provideMerge(NodeHttpServer.layerTest),
    Layer.provide(
      Layer.succeed(
        Tracer.Tracer,
        Tracer.make({
          span: (options) => {
            const span = new Tracer.NativeSpan(options);
            spans.push(span);

            return span;
          },
        }),
      ),
    ),
    Layer.provide(
      Logger.layer([Logger.make(({ message }) => logs.push(inspect(message, { depth: 10 })))]),
    ),
  );

  layer(server)((it) => {
    it.effect(
      "connects, validates initial sync, refreshes, enforces read-only and disconnects",
      () =>
        Effect.gen(function* () {
          const client = yield* HttpApiClient.make(FridgedoorApi);
          const request = { kind: "icloud" as const, username, password: Redacted.make(password) };

          fake.respondOnce(() => true, new Response(password, { status: 401 }));

          const denied = yield* client.caldav.connect({
            payload: request,
            responseMode: "response-only",
          });

          assert.equal(denied.status, 422);
          const diagnostic = yield* denied.text;
          assert.include(diagnostic, "app-specific password");

          const account = yield* client.caldav.connect({ payload: request });
          assert.equal((yield* client.caldav.connect({ payload: request })).id, account.id);
          assert.equal(account.baseUrl, "https://caldav.icloud.com/");
          const accounts = yield* client.caldav.listAccounts();
          assert.deepEqual(
            accounts.map(({ id }) => id),
            [account.id],
          );

          const accountParams = { accountId: account.id };
          const calendars = yield* client.caldav.listCalendars({ params: accountParams });
          assert.deepEqual(calendars, [
            {
              href: fake.collection,
              displayName: "Family & friends",
              color: "#FFAABBFF",
              supportsSyncCollection: true,
            },
          ]);

          const calendarId = SecureRandom.uuidV4Unsafe();
          const params = { calendarId };

          const payload = {
            value: calendar({ id: calendarId, name: "Family" }),
            source: "caldav" as const,
            ownerId: null,
            enabled: false,
            caldav: { accountId: account.id, href: fake.collection },
          };

          fake.put("dentist.ics", ics("dentist", "Dentist"));
          fake.put("broken.ics", "invalid");
          fake.respondOnce(
            ({ body }) => body.includes("calendar-multiget"),
            new Response(password, { status: 503 }),
          );

          const failed = yield* client.calendars.create({ payload, responseMode: "response-only" });
          assert.equal(failed.status, 422);
          const syncDiagnostic = yield* failed.text;
          assert.instanceOf(yield* client.calendars.get({ params }).pipe(Effect.flip), NotFound);

          const created = yield* client.calendars.create({ payload });
          assert.deepEqual(created.caldav, payload.caldav);
          assert.equal(created.sync?.pollIntervalSeconds, 300);
          assert.equal(created.sync?.enabled, false);
          assert.isNull(created.sync?.nextAttemptAt);

          const eventParams = { calendarId, uid: "dentist" };
          const original = yield* client.events.get({ params: eventParams });
          assert.equal(original.value.event.title, "Dentist");
          assert.instanceOf(
            yield* client.events
              .create({
                params,
                payload: { event: event({ calendarId }), overrides: [] },
              })
              .pipe(Effect.flip),
            ReadOnlyCalendar,
          );
          assert.instanceOf(
            yield* client.calendars
              .importIcs({
                params,
                query: { version: created.version },
                payload: ics("local", "Local"),
              })
              .pipe(Effect.flip),
            ReadOnlyCalendar,
          );

          fake.put("dentist.ics", ics("dentist", "Rescheduled"));
          const refreshed = yield* client.calendars.refresh({ params });
          assert.equal(
            (yield* client.events.get({ params: eventParams })).value.event.title,
            "Rescheduled",
          );

          const updated = yield* client.calendars.update({
            params,
            payload: { ...payload, version: refreshed.version, pollIntervalSeconds: 60 },
          });

          assert.equal(updated.sync?.pollIntervalSeconds, 60);

          yield* client.caldav.disconnect({ params: accountParams });
          assert.deepEqual(yield* client.caldav.listAccounts(), []);
          const disconnected = yield* client.calendars.get({ params });
          assert.isUndefined(disconnected.caldav);
          assert.isUndefined(disconnected.sync);
          assert.equal(
            (yield* client.events.get({ params: eventParams })).value.event.title,
            "Rescheduled",
          );
          yield* client.calendars.remove({ params, query: { version: disconnected.version } });

          assert.isNotEmpty(logs);
          assert.isNotEmpty(spans);

          const output = inspect(
            [
              account,
              accounts,
              calendars,
              created,
              refreshed,
              updated,
              diagnostic,
              syncDiagnostic,
              logs,
              spans.map((span) => [...span.attributes]),
            ],
            { depth: 15, maxArrayLength: null },
          );

          assert.notInclude(output, password);
          assert.notInclude(output, basicHeader);
        }),
    );

    it.effect("blocks a private generic endpoint before sending credentials", () =>
      Effect.gen(function* () {
        const client = yield* HttpApiClient.make(FridgedoorApi);
        const count = fake.requests.length;

        const failure = yield* client.caldav.connect({
          payload: {
            kind: "generic",
            baseUrl: "http://127.0.0.1/dav/",
            username,
            password: Redacted.make(password),
          },
          responseMode: "response-only",
        });

        assert.equal(failure.status, 422);
        assert.include(yield* failure.text, "blocked network");
        assert.lengthOf(fake.requests, count);
      }),
    );
  });
});
