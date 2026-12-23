import { NodeHttpServer } from "@effect/platform-node";
import { FridgedoorApi } from "@fridgedoor/domain/api";
import type { Member } from "@fridgedoor/domain/members";
import { Context, Effect, Layer, Ref } from "effect";
import { FetchHttpClient, HttpRouter } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { apiLayer } from "../../src/api.ts";
import { allowanceAccountsTable } from "../../src/allowances/migration.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { HouseholdTimeZoneStore } from "../../src/household-time-zone/store.ts";
import { membersTable } from "../../src/migrations/index.ts";
import { layerUrl } from "../../src/node/database.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { rewardAccountsTable } from "../../src/rewards/migration.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

export const member = { id: "ada", name: "Ada", colour: "blue" };

export const params = { memberId: member.id };

export const client = HttpApiClient.make(FridgedoorApi);

export const snapshot = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const members = yield* sql<typeof Member.Type>`SELECT * FROM ${sql(membersTable)}`;
  const rewards = yield* sql<{ incarnation: string }>`SELECT * FROM ${sql(rewardAccountsTable)}`;

  const allowances = yield* sql<{
    incarnation: string;
  }>`SELECT * FROM ${sql(allowanceAccountsTable)}`;

  return { members, rewards, allowances };
});

export class Publications extends Context.Service<
  Publications,
  Ref.Ref<ReadonlyArray<ReadonlyArray<typeof Member.Type>>>
>()("test/MembersPublications") {}

const countedChanges = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const changes = yield* HouseholdChanges;
    const sql = yield* SqlClient.SqlClient;
    const events = yield* Publications;

    const readCommitted = snapshot.pipe(
      Effect.provideService(SqlClient.SqlClient, sql),
      Effect.orDie,
      Effect.flatMap(({ members }) => Ref.update(events, (seen) => [...seen, members])),
    );

    return {
      ...changes,
      notify: changes.notify.pipe(Effect.andThen(sql.afterCommit(readCommitted))),
    };
  }),
);

const scheduler = SyncScheduler.layer({
  concurrency: 2,
  start: () => Effect.void,
  reschedule: () => Effect.void,
});

const server = (url: string) =>
  HttpRouter.serve(apiLayer(scheduler), { disableListenLog: true, disableLogger: true }).pipe(
    Layer.provideMerge(HouseholdTimeZoneStore.layer),
    Layer.provide(countedChanges),
    Layer.provideMerge(
      Layer.effect(Publications, Ref.make<ReadonlyArray<ReadonlyArray<typeof Member.Type>>>([])),
    ),
    Layer.provideMerge(layerUrl(url)),
    Layer.provide([FetchHttpClient.layer, IcsFeedPolicyLive]),
    Layer.provideMerge(NodeHttpServer.layerTest),
  );

const pg = process.env["TEST_DATABASE_URL"];

export const databases = [
  { dialect: "SQLite", server: server(":memory:") },
  ...(pg === undefined
    ? []
    : [{ dialect: "Postgres", server: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), server)) }]),
];
