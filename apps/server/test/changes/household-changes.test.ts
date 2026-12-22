import { describe, expect, layer } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar } from "@fridgedoor/calendar/testing";
import { Effect, Layer, Queue, Stream } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { layerUrl } from "../../src/node/database.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

const pg = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "SQLite", database: layerUrl(":memory:") },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "Postgres",
          database: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), (url) => layerUrl(url))),
        },
      ]),
];

describe.each(databases)("Household change bus on $dialect", ({ database }) => {
  layer(database, { buildPerTest: true })((it) => {
    it.effect(
      "subscribes both buses before ready and publishes only committed, readable data",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const calendars = yield* CalendarStore;
          const { changes, notify } = yield* HouseholdChanges;
          const events = yield* Queue.unbounded<"ready" | "changed">();
          yield* sql`CREATE TABLE change_probe (revision INTEGER NOT NULL)`;
          yield* changes.pipe(
            Stream.runForEach((event) => Queue.offer(events, event)),
            Effect.forkChild({ startImmediately: true }),
          );

          expect(yield* Queue.take(events)).toBe("ready");
          const family = calendar({ id: "family" });

          yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`INSERT INTO change_probe VALUES (1)`;
                yield* notify;
                yield* calendars.createCalendar(family);
                yield* TestClock.adjust(0);
                expect(yield* Queue.clear(events)).toEqual([]);

                return yield* Effect.fail("rollback");
              }),
            )
            .pipe(Effect.flip);
          expect(yield* sql`SELECT revision FROM change_probe`).toEqual([]);
          expect(yield* calendars.listCalendars()).toEqual([]);

          yield* TestClock.adjust(0);
          expect(yield* Queue.clear(events)).toEqual([]);

          yield* sql.withTransaction(
            sql`INSERT INTO change_probe VALUES (2)`.pipe(Effect.andThen(notify)),
          );
          expect(yield* Queue.take(events)).toBe("changed");
          expect(yield* sql`SELECT revision FROM change_probe`).toEqual([{ revision: 2 }]);

          yield* calendars.createCalendar(family);
          expect(yield* Queue.take(events)).toBe("changed");
          expect((yield* calendars.getCalendar(family.id)).value).toEqual(family);
        }),
    );
  });
});
