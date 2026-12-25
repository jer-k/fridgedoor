import { assert, describe, it } from "@effect/vitest";
import { AdminGate } from "@fridgedoor/domain/admin";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect, Match } from "effect";
import { HttpClientRequest, HttpServer } from "effect/http";
import { HttpApi } from "effect/http-api";
import { SqlClient } from "effect/sql";
import type { Observation } from "everystate";
import { linksTable } from "../../src/displays/pairing-migration.ts";
import {
  googleCalendarsTable,
  householdTable,
  householdTimeZoneTable,
  membersTable,
} from "../../src/migrations/index.ts";
import {
  basic,
  config,
  credentials,
  databases,
  demo,
  email,
  header,
  observations,
  password,
  requests,
  server,
} from "./admin-fixture.ts";
import { checkTrace } from "./admin-spec.ts";

it("matches the gated endpoint inventory in FridgedoorApi", () => {
  const gated: string[] = [];
  HttpApi.reflect(FridgedoorApi, {
    onGroup: () => {},
    onEndpoint: ({ group, endpoint, middleware }) => {
      if ([...middleware].some((entry) => entry.key === AdminGate.key))
        gated.push(`${group.identifier} ${endpoint.method} ${endpoint.path}`);
    },
  });

  assert.deepEqual(gated.sort(), [
    "admin GET /api/admin",
    "admin PUT /api/admin",
    "calendars PUT /api/calendars/:calendarId/google-writes",
    "householdTimeZone PUT /api/household/time-zone",
    "members DELETE /api/members/:memberId",
    "members POST /api/members",
    "members PUT /api/members/:memberId",
    "namedDisplays GET /api/admin/displays",
    "namedDisplays POST /api/admin/displays/approve",
    "namedDisplays POST /api/admin/displays/unlink",
    "namedDisplays PUT /api/admin/displays",
    "photoLibrary POST /api/admin/photos/change",
    "photoLibrary POST /api/admin/photos/library",
    "photoLibrary POST /api/admin/photos/thumbnail",
    "photoLibrary POST /api/admin/photos/upload",
  ]);
});

const adminRead = HttpClientRequest.get("/api/admin");

const endpoints = [
  ["admin-read", adminRead],
  [
    "admin-write",
    HttpClientRequest.put("/api/admin").pipe(
      HttpClientRequest.bodyJsonUnsafe({ name: "A", version: 0 }),
    ),
  ],
  [
    "household-write",
    HttpClientRequest.put("/api/household/time-zone").pipe(
      HttpClientRequest.bodyJsonUnsafe({ timeZone: "America/Los_Angeles", version: 0 }),
    ),
  ],
  [
    "household-write",
    HttpClientRequest.post("/api/members").pipe(
      HttpClientRequest.bodyJsonUnsafe({ id: "admin-test", name: "Ada", colour: "blue" }),
    ),
  ],
  [
    "google-grant",
    HttpClientRequest.put("/api/calendars/absent-google-link/google-writes").pipe(
      HttpClientRequest.bodyJsonUnsafe({
        linkId: "reviewed",
        accountUpdatedAt: "revision",
        enabled: true,
      }),
    ),
  ],
  ["display-read", HttpClientRequest.get("/api/admin/displays")],
  [
    "display-write",
    HttpClientRequest.post("/api/admin/displays/unlink").pipe(
      HttpClientRequest.bodyJsonUnsafe({
        linkId: "a6c063cd-e114-4727-b557-ccfa4c707844",
        revision: 1,
      }),
    ),
  ],
] as const;

const incorrect = "incorrect-synthetic-password";

const wrong = { authorization: basic(email, incorrect) };

const secrets = [
  email,
  password,
  incorrect,
  credentials.authorization.slice(6),
  wrong.authorization.slice(6),
];

const exposed = (text: string) => secrets.some((secret) => text.includes(secret));

const states = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  return Effect.all([
    sql`SELECT * FROM ${sql(googleCalendarsTable)} ORDER BY namespace, calendar_id`,
    sql`SELECT * FROM ${sql(householdTable)}`,
    sql`SELECT * FROM ${sql(householdTimeZoneTable)}`,
    sql`SELECT * FROM ${sql(membersTable)} ORDER BY id`,
    sql`SELECT * FROM ${sql(linksTable)} ORDER BY display_id`,
  ]);
});

const modes = [
  { mode: "disabled", settings: "absent", demoFlag: false, env: {} },
  { mode: "protected", settings: "valid", demoFlag: true, env: { ...demo, ...config } },
  {
    mode: "misconfigured",
    settings: "bad",
    demoFlag: true,
    env: { ...demo, FRIDGEDOOR_ADMIN_EMAIL: email },
  },
  { mode: "demo", settings: "absent", demoFlag: true, env: demo },
] as const;

describe.each(databases)("Admin gate replay on $dialect", ({ database }) => {
  for (const { mode, settings, demoFlag, env } of modes) {
    it.effect(`replays ${mode} access and response metadata`, () =>
      Effect.gen(function* () {
        const url = yield* database;
        const observed = observations();
        yield* Effect.gen(function* () {
          const send = yield* requests;
          const snapshot = yield* states;
          const origin = yield* HttpServer.addressFormattedWith(Effect.succeed);
          const access = yield* send(HttpClientRequest.get("/api/admin/access"), credentials);
          assert.equal(access.status, 200);
          assert.equal(access.headers["cache-control"], "no-store");
          assert.deepEqual(yield* access.json, { mode });
          assert.isUndefined(access.headers["www-authenticate"]);
          assert.isFalse(exposed(JSON.stringify(access.headers)));

          const trace: Observation[] = [{ state: { status: "forbidden" } }];

          for (const [endpoint, request] of endpoints) {
            for (const [credential, auth, intent, headers] of [
              ["none", {}, "valid", header],
              ["wrong", wrong, "valid", header],
              ["right", credentials, "missing-header", {}],
              ["right", credentials, "bad-header", { "x-fridgedoor-admin": "0" }],
              ["right", credentials, "foreign-site", { ...header, "sec-fetch-site": "same-site" }],
              [
                "right",
                credentials,
                "foreign-origin",
                { ...header, origin: "https://other.example.test" },
              ],
              [
                "right",
                credentials,
                "valid",
                { ...header, "sec-fetch-site": "same-origin", origin },
              ],
            ] as const) {
              const before = yield* snapshot;
              const count = observed.publications;
              const response = yield* send(request, { ...auth, ...headers });
              const challenge = response.headers["www-authenticate"];

              const status = Match.value(response.status).pipe(
                Match.when(401, () => "required"),
                Match.when(403, () => "forbidden"),
                Match.orElse(() => "admitted"),
              );

              const denied = status !== "admitted";
              const body = yield* response.text;
              const params = [settings, demoFlag, endpoint, credential, intent];
              const context = `${request.method} ${request.url} ${JSON.stringify(params)}`;

              if (denied) {
                assert.deepEqual(yield* snapshot, before, context);
                assert.equal(observed.publications, count, context);
                assert.deepEqual(
                  JSON.parse(body),
                  {
                    _tag: status === "required" ? "AdminRequired" : "AdminForbidden",
                  },
                  context,
                );
              } else if (endpoint === "google-grant") {
                assert.equal(response.status, 404, context);
              } else if (endpoint === "display-write") {
                assert.equal(response.status, 409, context);
              } else {
                assert.include([200, 201, 409], response.status, context);
              }

              trace.push({
                action: "Request",
                params,
                state: {
                  mode,
                  status,
                  challenge: challenge !== undefined,
                  cached: response.headers["cache-control"] !== "no-store",
                  exposed: exposed(JSON.stringify(response.headers) + body),
                  ...(denied && { changed: false, published: false }),
                },
              });
            }
          }

          assert.isTrue(observed.logs.some((entry) => entry.includes("Sent HTTP response")));
          assert.isFalse(observed.logs.some(exposed), "Administrator credentials appeared in logs");
          yield* Effect.promise(() => checkTrace("Gate", trace, 2, { cached: true }, 1));
        }).pipe(Effect.provide(server(url, env, observed)));
      }),
    );
  }
});
