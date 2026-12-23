import { TaskStore } from "../../src/tasks/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import { assert, describe, layer } from "@effect/vitest";
import { departurePreparationLinksTable } from "../../src/migrations/index.ts";
import { PreparationUnlink } from "@fridgedoor/domain/departure-preparation";
import { Effect } from "effect";
import { ada, overlap, timeZone } from "../allowances/allowances-fixture.ts";
import { vevent, ics } from "../fake-ics-feed.ts";
import {
  before,
  chore,
  completion,
  cutoff,
  databases,
  firstEvent,
  fixture,
  secondEvent,
  slot,
} from "./departure-fixture.ts";

describe.each(databases)("Departure checklist replays on $dialect", ({ dialect, fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("serializes two competing links and preserves the last receipt only", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const a = f.request(yield* f.choose());
        const b = f.request(yield* f.choose(secondEvent));
        const publications = yield* f.publications;

        const [winner, loser] = yield* overlap(
          f.sql,
          f.preparation.change(firstEvent, a).pipe(f.withClock),
          f.preparation.change(secondEvent, b).pipe(f.withClock, Effect.flip),
          Effect.map(f.publications, (count) => assert.strictEqual(count, publications)),
        );

        assert.strictEqual(loser._tag, "Conflict");
        assert.deepStrictEqual(
          (yield* f.read()).items.map(({ linkId }) => linkId),
          [winner.linkId],
        );
        assert.isEmpty((yield* f.read(secondEvent)).items);
        assert.strictEqual(yield* f.publications, publications + 1);

        yield* f.at(cutoff);
        assert.deepStrictEqual(
          yield* f.preparation.change(firstEvent, a).pipe(f.withClock),
          winner,
        );

        const changed = { ...a, change: { ...a.change, timeZone: "America/Los_Angeles" } };
        assert.strictEqual(
          (yield* f.preparation.change(firstEvent, changed).pipe(f.withClock, Effect.flip))._tag,
          "Conflict",
        );

        const unlink = {
          ...a,
          version: winner.version,
          change: PreparationUnlink.make({ linkId: winner.linkId }),
        };

        const removed = yield* f.preparation.change(firstEvent, unlink).pipe(f.withClock);
        assert.deepStrictEqual(
          yield* f.preparation.change(firstEvent, unlink).pipe(f.withClock),
          removed,
        );
        assert.strictEqual(
          (yield* f.preparation.change(firstEvent, a).pipe(f.withClock, Effect.flip))._tag,
          "Conflict",
        );
        assert.isEmpty((yield* f.read()).items);
        assert.strictEqual(yield* f.publications, publications + 2);
      }),
    );

    for (const edit of [
      "chore edit",
      "chore removal",
      "member edit",
      "member removal",
      "event removal",
      "travel edit",
    ] as const) {
      it.effect(`revalidates a prepared link after a concurrent ${edit}`, () =>
        Effect.gen(function* () {
          const f = yield* fixture;
          const tasks = yield* TaskStore;
          const members = yield* MemberStore;
          const request = f.request(yield* f.choose());
          const saved = yield* f.calendarStore.getEvent(firstEvent.calendarId, firstEvent.uid);

          const mutate = Effect.gen(function* () {
            switch (edit) {
              case "chore edit":
                yield* tasks.updateTask(
                  slot.taskId,
                  { ...chore, title: "Other title" },
                  f.task.version,
                );

                return;
              case "chore removal":
                yield* tasks.removeTask(slot.taskId, f.task.version);

                return;
              case "member edit":
                yield* members.update(ada.id, { ...ada, name: "Other name" }, f.memberVersion);

                return;
              case "member removal":
                yield* members.remove(ada.id, f.memberVersion);

                return;
              case "event removal":
                yield* f.calendarStore.deleteEvent(
                  firstEvent.calendarId,
                  firstEvent.uid,
                  saved.version,
                );

                return;
              case "travel edit":
                yield* f.travel.set(firstEvent, {
                  ...request,
                  travelMinutes: 45,
                  version: request.travelVersion,
                });
            }
          });

          const [, failure] = yield* overlap(
            f.sql,
            mutate,
            f.preparation.change(firstEvent, request).pipe(f.withClock, Effect.flip),
          );

          assert.strictEqual(failure._tag, edit === "event removal" ? "NotFound" : "Conflict");
          assert.isEmpty((yield* f.read(secondEvent)).items);
        }),
      );
    }

    it.effect("fences a new link when a task lock wait reaches the cutoff", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const tasks = yield* TaskStore;
        const request = f.request(yield* f.choose());
        const initial = yield* f.publications;
        yield* f.at(before);

        const [, failure] = yield* overlap(
          f.sql,
          tasks.getLockedTask(slot.taskId),
          f.preparation.change(firstEvent, request).pipe(f.withClock, Effect.flip),
          f.at(cutoff),
        );

        assert.strictEqual(failure._tag, "Conflict");
        assert.isEmpty((yield* f.read()).items);
        assert.strictEqual(yield* f.publications, initial);
      }),
    );

    it.effect("lets the canonical task win a race with a prepared check-off", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const tasks = yield* TaskStore;
        yield* f.link();
        const linked = yield* f.read();
        const { key, request } = completion(linked, "done");
        const initial = yield* f.publications;

        const [, stale] = yield* overlap(
          f.sql,
          tasks.complete({ ...slot, status: "done" }, timeZone).pipe(f.withClock),
          f.preparation.setCompletion(key, request).pipe(f.withClock, Effect.flip),
        );

        assert.strictEqual(stale._tag, "Conflict");
        const [done] = (yield* f.read()).items;
        assert.isDefined(done);
        assert.strictEqual(done.status, "done");
        assert.isNotNull(done.slotVersion);
        assert.strictEqual(yield* f.publications, initial + 1);

        yield* tasks.complete({ ...slot, status: "done" }, timeZone).pipe(f.withClock);
        assert.deepStrictEqual((yield* f.read()).items, [done]);
        assert.strictEqual(yield* f.publications, initial + 1);

        yield* tasks.undo(slot, timeZone).pipe(f.withClock);
        const [pending] = (yield* f.read()).items;
        assert.isDefined(pending);
        assert.strictEqual(pending.status, "pending");
        assert.notStrictEqual(pending.slotVersion, done.slotVersion);
        assert.isNotNull(pending.slotVersion);
        assert.strictEqual(yield* f.publications, initial + 2);
        assert.strictEqual(
          (yield* f.preparation.setCompletion(key, request).pipe(f.withClock, Effect.flip))._tag,
          "Conflict",
        );

        yield* tasks.undo(slot, timeZone).pipe(f.withClock);
        assert.deepStrictEqual((yield* f.read()).items, [pending]);
        assert.strictEqual(yield* f.publications, initial + 2);
      }),
    );

    it.effect(
      "rejects a reviewed replacement after another client links under the event lock",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture;
          const saved = yield* f.calendarStore.getEvent(firstEvent.calendarId, firstEvent.uid);
          const review = yield* f.read();
          const request = f.request(yield* f.choose());

          const [linked, stale] = yield* overlap(
            f.sql,
            f.preparation.change(firstEvent, request).pipe(f.withClock),
            f.householdCalendars
              .writeEvents(
                firstEvent.calendarId,
                Effect.gen(function* () {
                  yield* f.preparation.requireReviewedVersion(firstEvent, review.version);
                  yield* f.calendarStore.updateEvent(
                    { ...saved.value, event: { ...saved.value.event, title: "Moved practice" } },
                    saved.version,
                  );
                }),
              )
              .pipe(Effect.flip),
          );

          assert.strictEqual(stale._tag, "Conflict");
          assert.strictEqual(
            (yield* f.calendarStore.getEvent(firstEvent.calendarId, firstEvent.uid)).version,
            saved.version,
          );
          assert.deepStrictEqual(
            (yield* f.read()).items.map(({ linkId }) => linkId),
            [linked.linkId],
          );
        }),
    );

    it.effect(
      "discards the link and pending notification when its outer transaction rolls back",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture;
          const start = yield* f.publications;
          const request = f.request(yield* f.choose());

          yield* f.sql
            .withTransaction(
              f.preparation
                .change(firstEvent, request)
                .pipe(f.withClock, Effect.andThen(Effect.fail("rollback"))),
            )
            .pipe(Effect.flip);

          assert.strictEqual(yield* f.publications, start);
          assert.isEmpty((yield* f.read()).items);

          yield* f.preparation.change(firstEvent, request).pipe(f.withClock);
          assert.strictEqual(yield* f.publications, start + 1);
        }),
    );

    it.effect("does not revive the old association after restoring a member name", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const members = yield* MemberStore;
        const request = f.request(yield* f.choose());
        yield* f.preparation.change(firstEvent, request).pipe(f.withClock);

        const renamed = yield* members.update(
          ada.id,
          { ...ada, name: "New name" },
          f.memberVersion,
        );

        assert.isEmpty((yield* f.read()).items);
        yield* members.update(ada.id, ada, renamed.version);
        assert.isEmpty((yield* f.read()).items);
        assert.strictEqual(
          (yield* f.preparation.change(firstEvent, request).pipe(f.withClock, Effect.flip))._tag,
          "Conflict",
        );
        yield* f.link(secondEvent);
        assert.lengthOf((yield* f.read(secondEvent)).items, 1);
      }),
    );

    it.effect("deletes checklist associations with a calendar and keeps the canonical chore", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const tasks = yield* TaskStore;
        const { linkId } = yield* f.link();
        const saved = yield* f.calendarStore.getCalendar(firstEvent.calendarId);
        yield* f.calendarStore.deleteCalendar(saved.value.id, saved.version);

        const rows =
          yield* f.sql`SELECT id FROM ${f.sql(departurePreparationLinksTable)} WHERE id = ${linkId}`;

        assert.isEmpty(rows);
        assert.strictEqual((yield* tasks.getTask(slot.taskId)).version, f.task.version);
      }),
    );

    if (dialect === "Postgres") {
      it.effect("locks the task before taking any existing checklist link row lock", () =>
        Effect.gen(function* () {
          const f = yield* fixture;
          const tasks = yield* TaskStore;
          const members = yield* MemberStore;
          yield* members.create("sam", { name: "Sam", colour: "green" });

          const task = yield* tasks.updateTask(
            slot.taskId,
            { ...chore, assignees: [ada.id, "sam"] },
            f.task.version,
          );

          const { linkId } = yield* f.link();
          const request = f.request(yield* f.choose());

          const [, linked] = yield* overlap(
            f.sql,
            tasks.getLockedTask(task.id),
            f.preparation.change(firstEvent, request).pipe(f.withClock),
            Effect.gen(function* () {
              const rows = yield* f.sql.withTransaction(
                f.sql`SELECT id FROM ${f.sql(departurePreparationLinksTable)} WHERE id = ${linkId} FOR UPDATE NOWAIT`,
              );

              assert.lengthOf(rows, 1);
            }).pipe(Effect.orDie),
          );

          assert.notStrictEqual(linked.linkId, linkId);
          assert.lengthOf((yield* f.read()).items, 2);
        }),
      );
    }

    it.effect("holds a feed deletion open while a client tries to link its old event", () =>
      Effect.gen(function* () {
        const f = yield* fixture;
        const tasks = yield* TaskStore;
        const initial = yield* f.calendarStore.getCalendar(firstEvent.calendarId);
        const state = { cursor: null, etag: null, lastSyncAt: null };
        const body = ics(vevent(firstEvent.uid, "Imported appointment"));
        yield* f.calendarStore.applyIcsFeed(
          firstEvent.calendarId,
          initial.version,
          null,
          state,
          body,
        );
        const current = yield* f.calendarStore.getCalendar(firstEvent.calendarId);
        const event = yield* f.calendarStore.getEvent(firstEvent.calendarId, firstEvent.uid);
        const travel = yield* f.travel.get(firstEvent);
        yield* f.travel.set(firstEvent, {
          ...travel,
          eventVersion: event.version,
          travelMinutes: 20,
        });
        const request = f.request(yield* f.choose());
        const sync = yield* f.calendarStore.getSyncState(firstEvent.calendarId);
        assert.isNotNull(sync);

        const [, stale] = yield* overlap(
          f.sql,
          f.calendarStore.applyIcsFeed(
            firstEvent.calendarId,
            current.version,
            sync.version,
            state,
            ics(),
          ),
          f.preparation.change(firstEvent, request).pipe(f.withClock, Effect.flip),
        );

        assert.strictEqual(stale._tag, "NotFound");
        assert.strictEqual((yield* tasks.getTask(slot.taskId)).version, f.task.version);
      }),
    );
  });
});
