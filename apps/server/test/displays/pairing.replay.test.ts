import { assert, describe, layer } from "@effect/vitest";
import { Deferred, Effect, Fiber, Redacted } from "effect";
import { Statement } from "effect/sql";
import { attemptsTable, linksTable } from "../../src/displays/pairing-migration.ts";
import { overlap } from "../allowances/allowances-fixture.ts";
import {
  databases,
  display,
  fixture,
  name,
  preferences,
  proof,
  second,
} from "./pairing-fixture.ts";

const badCode = Redacted.make("IIIIIIII");

describe.each(databases)("Pairing replays on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("serializes two first starts and binds each code to its proof and display", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        const stranger = proof(1, "b");

        yield* Effect.gen(function* () {
          const [first, competing] = yield* overlap(
            f.sql,
            f.start(),
            Effect.flip(f.start(stranger)),
          );

          assert.equal(competing._tag, "Conflict");
          assert.deepEqual(yield* f.pairing.status(stranger), { state: "unlinked" });
          assert.equal((yield* Effect.flip(f.start(stranger, true)))._tag, "Conflict");

          const other = yield* f.start(second);
          const current = yield* f.start(display, true);
          assert.equal((yield* Effect.flip(f.approve(first.code)))._tag, "Conflict");
          const linked = yield* f.approve(current.code);
          assert.equal(linked.preferences.id, display.id);
          assert.equal((yield* Effect.flip(f.approve(current.code)))._tag, "Conflict");
          assert.equal((yield* Effect.flip(f.start(stranger)))._tag, "Conflict");
          assert.equal((yield* Effect.flip(f.start(display, true)))._tag, "Conflict");
          assert.deepEqual(yield* f.pairing.status(stranger), { state: "unlinked" });
          assert.equal(
            (yield* Effect.flip(f.pairing.disconnect({ ...stranger, linkId: linked.linkId })))._tag,
            "Conflict",
          );
          assert.equal((yield* f.approve(other.code)).preferences.id, second.id);
          assert.equal(yield* f.publications, 0);
        }).pipe(f.withClock);
      }),
    );

    it.effect("approves against a rotation held open and rejects the rotated code", () =>
      Effect.gen(function* () {
        const f = yield* fixture();

        yield* Effect.gen(function* () {
          const initial = yield* f.start();

          const [rotated, rejected] = yield* overlap(
            f.sql,
            f.start(display, true),
            Effect.flip(f.approve(initial.code)),
          );

          assert.equal(rejected._tag, "Conflict");

          const [entry, late] = yield* overlap(
            f.sql,
            f.approve(rotated.code),
            Effect.flip(f.start(display, true)),
          );

          assert.equal(late._tag, "Conflict");
          assert.deepEqual(yield* f.pairing.list, [entry]);
        }).pipe(f.withClock);
      }),
    );

    it.effect("checks expiry after a row lock and also after a competing cleanup", () =>
      Effect.gen(function* () {
        const f = yield* fixture();

        yield* Effect.gen(function* () {
          const initial = yield* f.start();
          yield* f.at(299_999);
          const table = f.sql(linksTable);

          const [, blocked] = yield* overlap(
            f.sql,
            f.sql`UPDATE ${table} SET last_seen = last_seen WHERE display_id = ${display.id}`,
            Effect.flip(f.approve(initial.code)),
            f.at(300_000),
          );

          assert.equal(blocked._tag, "Conflict");
          assert.deepEqual(yield* f.pairing.list, []);

          const [, afterCleanup] = yield* overlap(
            f.sql,
            f.start(second),
            Effect.flip(f.approve(initial.code)),
          );

          assert.equal(afterCleanup._tag, "Conflict");
          assert.deepEqual(yield* f.pairing.status(display), { state: "unlinked" });
          assert.equal(yield* f.publications, 0);
        }).pipe(f.withClock);
      }),
    );

    it.effect(
      "rolls back a conflicting edit and protects re-pairing against reviewed requests",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();

          yield* Effect.gen(function* () {
            const initial = yield* f.start();
            const original = yield* f.approve(initial.code);

            const local = yield* f.displays.update(display.id, {
              ...preferences,
              launch: "calendar",
            });

            const edit = { ...original, name: "Office", preferences };
            assert.equal((yield* Effect.flip(f.pairing.update(edit)))._tag, "Conflict");
            assert.deepEqual(yield* f.pairing.list, [{ ...original, preferences: local }]);

            const [saved, oldUnlink] = yield* overlap(
              f.sql,
              f.pairing.update({
                ...edit,
                preferences: { ...preferences, version: local.version },
              }),
              Effect.flip(f.pairing.unlink(original)),
              Effect.map(f.publications, (count) => assert.equal(count, 1)),
            );

            assert.equal(oldUnlink._tag, "Conflict");
            assert.equal(yield* f.publications, 2);
            assert.deepEqual(yield* f.pairing.status(display), {
              state: "linked",
              linkId: saved.linkId,
              name: saved.name,
            });

            const [, oldEdit] = yield* overlap(
              f.sql,
              f.pairing.unlink(saved),
              Effect.flip(
                f.pairing.update({
                  ...saved,
                  name,
                  preferences: { ...preferences, version: saved.preferences.version },
                }),
              ),
            );

            assert.equal(oldEdit._tag, "Conflict");
            assert.deepEqual(yield* f.pairing.status(display), { state: "unlinked" });
            assert.deepEqual(yield* f.displays.get(display.id), saved.preferences);

            const replacement = yield* f.start(proof(1, "b"));
            const next = yield* f.approve(replacement.code);
            assert.notEqual(next.linkId, saved.linkId);
            assert.equal((yield* Effect.flip(f.pairing.unlink(saved)))._tag, "Conflict");
            assert.equal((yield* Effect.flip(f.pairing.update(edit)))._tag, "Conflict");
            assert.deepEqual(yield* f.pairing.list, [next]);

            const renamed = yield* f.pairing.update({ ...next, name: "Hall" });
            assert.equal(renamed.revision, next.revision + 1);
            yield* f.pairing.disconnect({ ...proof(1, "b"), linkId: renamed.linkId });
            assert.deepEqual(yield* f.pairing.list, []);
            assert.deepEqual(yield* f.displays.get(display.id), saved.preferences);
            assert.equal(yield* f.publications, 2);
          }).pipe(f.withClock);
        }),
    );

    it.effect("starts after an unlink and keeps the reviewed link identity separate", () =>
      Effect.gen(function* () {
        const f = yield* fixture();

        yield* Effect.gen(function* () {
          const challenge = yield* f.start();
          const link = yield* f.approve(challenge.code);
          const other = proof(1, "b");
          const [, next] = yield* overlap(f.sql, f.pairing.unlink(link), f.start(other));
          assert.deepEqual(yield* f.pairing.status(display), { state: "unlinked" });
          const replacement = yield* f.approve(next.code);
          assert.notEqual(replacement.linkId, link.linkId);
          assert.equal(replacement.revision, link.revision);
          assert.equal(replacement.preferences.version, link.preferences.version);
          assert.equal((yield* Effect.flip(f.pairing.unlink(link)))._tag, "Conflict");
          assert.equal(
            (yield* Effect.flip(f.pairing.update({ ...link, name: "Stale", preferences })))._tag,
            "Conflict",
          );
          assert.equal(
            (yield* Effect.flip(f.pairing.disconnect({ ...other, linkId: link.linkId })))._tag,
            "Conflict",
          );
          assert.deepEqual(yield* f.pairing.list, [replacement]);
        }).pipe(f.withClock);
      }),
    );

    it.effect("a late presence write does not mark a replacement link seen", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        const writing = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();

        yield* Effect.gen(function* () {
          const first = yield* f.start();
          const original = yield* f.approve(first.code);
          yield* f.at(90_000);

          const status = yield* f.pairing.status(display).pipe(
            Effect.provideService(Statement.CurrentTransformer, (statement) =>
              statement.compile(true)[0].includes("SET last_seen")
                ? Deferred.succeed(writing, undefined).pipe(
                    Effect.andThen(Deferred.await(release)),
                    Effect.as(statement),
                  )
                : Effect.succeed(statement),
            ),
            Effect.forkChild,
          );

          yield* Deferred.await(writing).pipe(Effect.timeout("5 seconds"));
          yield* f.pairing.unlink(original);
          const issued = yield* f.start(proof(1, "b"));
          const replacement = yield* f.approve(issued.code);
          const table = f.sql(linksTable);
          yield* f.sql`UPDATE ${table} SET last_seen = ${original.lastSeen}
            WHERE link_id = ${replacement.linkId}`;
          yield* Deferred.succeed(release, undefined);

          assert.deepEqual(yield* Fiber.join(status), {
            state: "linked",
            linkId: original.linkId,
            name,
          });
          assert.deepEqual(yield* f.pairing.list, [
            { ...replacement, lastSeen: original.lastSeen },
          ]);
          assert.deepEqual(yield* f.pairing.status(display), { state: "unlinked" });
          assert.equal(yield* f.publications, 0);
        }).pipe(f.withClock);
      }),
    );

    it.effect("charges concurrent misses and rolls back a failed linked preferences read", () =>
      Effect.gen(function* () {
        const f = yield* fixture();

        yield* Effect.gen(function* () {
          const initial = yield* f.start();
          const miss = Effect.flip(f.approve(badCode));

          for (let n = 0; n < 9; n++) assert.equal((yield* miss)._tag, "Conflict");
          yield* f.failRead(true);
          assert.equal((yield* Effect.flip(f.approve(initial.code)))._tag, "DatabaseUnavailable");
          assert.equal((yield* f.pairing.status(display)).state, "pending");

          const [, limited] = yield* overlap(
            f.sql,
            Effect.gen(function* () {
              const table = f.sql(attemptsTable);
              yield* f.sql`UPDATE ${table} SET attempts = attempts WHERE action = 'approve'`;
            }),
            Effect.gen(function* () {
              const results = yield* Effect.all([miss, miss], { concurrency: 2 });

              return results.map((error) => error._tag).sort();
            }),
          );

          assert.deepEqual(limited, ["Conflict", "PairingLimited"]);
          yield* f.failRead(false);
          assert.equal((yield* Effect.flip(f.approve(initial.code)))._tag, "PairingLimited");
          yield* f.at(60_000);
          yield* f.approve(initial.code);
          assert.equal(yield* f.publications, 0);
        }).pipe(f.withClock);
      }),
    );

    it.effect("bounds starts and pending rows when contenders reach each boundary", () =>
      Effect.gen(function* () {
        const f = yield* fixture();

        yield* Effect.gen(function* () {
          for (let n = 1; n <= 15; n++) yield* f.start(proof(n));

          const [, overWindow] = yield* overlap(
            f.sql,
            f.start(proof(16)),
            Effect.flip(f.start(proof(17))),
          );

          assert.equal(overWindow._tag, "PairingLimited");
          yield* f.at(60_000);

          for (let n = 17; n <= 31; n++) yield* f.start(proof(n));
          yield* f.at(120_000);

          const [, overCapacity] = yield* overlap(
            f.sql,
            f.start(proof(32)),
            Effect.flip(f.start(proof(33))),
          );

          assert.equal(overCapacity._tag, "PairingLimited");
          assert.deepEqual(yield* f.pairing.status(proof(33)), { state: "unlinked" });
          assert.equal(yield* f.publications, 0);
        }).pipe(f.withClock);
      }),
    );
  });
});
