import { assert, describe, layer } from "@effect/vitest";
import { date, utc, zoned } from "@fridgedoor/calendar/testing";
import { Conflict } from "@fridgedoor/domain/shared";
import { AfterCompletionSchedule, OnceSchedule, RepeatingSchedule } from "@fridgedoor/domain/tasks";
import { Deferred, Effect, Fiber } from "effect";
import { overlap } from "../allowances/allowances-fixture.ts";
import {
  databases,
  display,
  fixture,
  options,
  other,
  taskDetails,
  write,
} from "./reminders-fixture.ts";

describe.each(databases)("Reminder replays on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect("locks competing snooze and dismiss writes and publishes only the winner", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* Effect.gen(function* () {
          yield* f.store.updateSettings(display, {
            ...options,
            version: 0,
            departures: false,
            chores: false,
          });
          yield* f.seedEvent();
          const item = yield* f.item();
          const snooze = write(1, item, "snooze");
          const dismiss = write(2, item);
          const baseline = yield* f.changes;
          const reviewed = yield* Deferred.make<void>();
          const deliver = yield* Deferred.make<void>();
          yield* f.beforeWrite(
            Deferred.succeed(reviewed, undefined).pipe(Effect.andThen(Deferred.await(deliver))),
          );

          const contender = yield* f.service
            .act(display, item.reminderId, "UTC", dismiss)
            .pipe(Effect.flip, Effect.forkChild);

          yield* Deferred.await(reviewed);
          yield* f.beforeWrite(Effect.void);

          const [receipt, conflict] = yield* overlap(
            f.sql,
            f.service.act(display, item.reminderId, "UTC", snooze),
            Deferred.succeed(deliver, undefined).pipe(Effect.andThen(Fiber.join(contender))),
            Effect.map(f.changes, (count) => assert.equal(count, baseline)),
          );

          assert.instanceOf(conflict, Conflict);
          assert.equal(receipt.version, snooze.operationId);
          assert.equal(yield* f.changes, baseline + 1);
          const after = yield* f.rows;
          assert.lengthOf(after.tables[1]!, 1);
          assert.lengthOf(after.tables[2]!, 1);
          assert.deepEqual(yield* f.service.act(display, item.reminderId, "UTC", snooze), receipt);
          assert.deepEqual(yield* f.rows, after);
        }).pipe(f.withClock);
      }),
    );

    it.effect("serializes conflicting first settings saves and round trips nullable options", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        const request = { ...options, version: 0, eventLeadMinutes: null, quietHours: null };

        const [saved, conflict] = yield* overlap(
          f.sql,
          f.store.updateSettings(display, request),
          f.store
            .updateSettings(display, { ...request, quietHours: { start: "22:00", end: "06:00" } })
            .pipe(Effect.flip),
          Effect.map(f.changes, (count) => assert.equal(count, 0)),
        );

        assert.instanceOf(conflict, Conflict);
        assert.deepEqual(saved, { ...request, id: display, version: 1 });
        const rows = yield* f.rows;
        assert.equal(rows.changes, 1);
        assert.deepEqual(yield* f.store.getSettings(display), saved);
        assert.deepEqual(yield* f.store.updateSettings(display, request), saved);
        assert.deepEqual(yield* f.rows, rows);
        assert.equal((yield* f.store.getSettings(other)).version, 0);
      }),
    );

    it.effect("rejects an action reviewed before a settings change, including off and on", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* Effect.gen(function* () {
          yield* f.store.updateSettings(display, { ...options, version: 0 });
          yield* f.seedEvent();
          const item = yield* f.item();
          const reviewed = yield* Deferred.make<void>();
          const deliver = yield* Deferred.make<void>();
          yield* f.beforeWrite(
            Deferred.succeed(reviewed, undefined).pipe(Effect.andThen(Deferred.await(deliver))),
          );

          const pending = yield* f.service
            .act(display, item.reminderId, "UTC", write(1, item))
            .pipe(Effect.flip, Effect.forkChild);

          yield* Deferred.await(reviewed);

          const holder = f.store
            .updateSettings(display, { ...options, version: 1, enabled: false })
            .pipe(Effect.andThen(f.store.updateSettings(display, { ...options, version: 2 })));

          const [, conflict] = yield* overlap(
            f.sql,
            holder,
            Deferred.succeed(deliver, undefined).pipe(Effect.andThen(Fiber.join(pending))),
          );

          assert.instanceOf(conflict, Conflict);
          const after = yield* f.rows;
          assert.equal(after.changes, 3);
          assert.deepEqual(after.tables.slice(1), [[], []]);
          assert.deepEqual(yield* f.list(), [item]);
        }).pipe(f.withClock);
      }),
    );

    it.effect("gives a full snooze when delivery was delayed and projects by instant", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* Effect.gen(function* () {
          yield* f.store.updateSettings(display, { ...options, version: 0 });
          yield* f.seedEvent();
          const item = yield* f.item();
          const payload = write(1, item, "snooze");
          const act = f.service.act(display, item.reminderId, "UTC", payload);
          const reviewed = yield* Deferred.make<void>();
          const deliver = yield* Deferred.make<void>();
          yield* f.beforeWrite(
            Deferred.succeed(reviewed, undefined).pipe(Effect.andThen(Deferred.await(deliver))),
          );
          const pending = yield* act.pipe(Effect.forkChild);
          yield* Deferred.await(reviewed);
          yield* f.beforeWrite(Effect.void);

          const [, receipt] = yield* overlap(
            f.sql,
            f.store.getSettings(display, true),
            Deferred.succeed(deliver, undefined).pipe(Effect.andThen(Fiber.join(pending))),
            f.at("2026-06-01T09:01:00.127Z"),
          );

          assert.equal(receipt.snoozedUntil, "2026-06-01T09:11:00.127Z");
          assert.deepEqual(yield* f.list(), []);
          yield* f.at("2026-06-01T09:11:00Z");
          assert.deepEqual(yield* f.list(), []);
          yield* f.at("2026-06-01T09:11:00.127Z");
          assert.deepEqual(yield* f.item(), { ...item, version: receipt.version });
          yield* f.at("2026-06-01T09:10:00Z");
          assert.deepEqual(yield* f.list(), []);
          yield* f.at("2026-06-01T09:11:00.127Z");
          yield* f.beforeWrite(Effect.void);
          yield* f.service.act(display, item.reminderId, "UTC", write(2, yield* f.item()));
          yield* f.store.updateSettings(display, { ...options, version: 1, enabled: false });
          yield* f.at("2026-06-01T10:00:00Z");
          const snapshot = yield* f.rows;
          assert.deepEqual(yield* act, receipt);

          for (const [id, zone, request] of [
            [item.reminderId, "UTC", { ...payload, action: "dismiss" }],
            [item.reminderId, "America/New_York", payload],
            ["f".repeat(64), "UTC", payload],
            [item.reminderId, "UTC", { ...payload, version: receipt.version }],
          ] as const) {
            assert.instanceOf(
              yield* f.service.act(display, id, zone, request).pipe(Effect.flip),
              Conflict,
            );
          }

          assert.deepEqual(yield* f.rows, snapshot);
        }).pipe(f.withClock);
      }),
    );

    it.effect(
      "keeps dismissal per display and scheduled start through edits, disable, and restore",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            for (const id of [display, other])
              yield* f.store.updateSettings(id, { ...options, version: 0 });
            const { value, version } = yield* f.seedEvent();
            const original = yield* f.item();
            const dismiss = write(1, original);
            yield* f.service.act(display, original.reminderId, "UTC", dismiss);
            assert.deepEqual(yield* f.item(other), original);
            const rename = { ...value, event: { ...value.event, title: "Swim later" } };
            const renamed = yield* f.calendars.updateEvent(rename, version);
            assert.equal((yield* f.item(other)).reminderId, original.reminderId);
            assert.deepEqual(yield* f.list(), []);
            yield* f.store.updateSettings(display, { ...options, version: 1, enabled: false });
            yield* f.store.updateSettings(display, { ...options, version: 2 });

            const moved = yield* f.calendars.updateEvent(
              { ...rename, event: { ...rename.event, start: utc("2026-06-01T09:08:00Z") } },
              renamed.version,
            );

            assert.notEqual((yield* f.item()).reminderId, original.reminderId);
            const restored = yield* f.calendars.updateEvent(rename, moved.version);
            assert.deepEqual(yield* f.list(), []);
            assert.equal((yield* f.item(other)).reminderId, original.reminderId);
            yield* f.calendars.updateEvent(
              { ...rename, event: { ...rename.event, status: "cancelled" } },
              restored.version,
            );
            assert.deepEqual(yield* f.list(other), []);
          }).pipe(f.withClock);
        }),
    );

    it.effect(
      "uses independent event and travel identities and honors a fully quiet lifetime",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            yield* f.at("2026-06-01T23:45:00Z");
            const { key, version: eventVersion } = yield* f.seedEvent("2026-06-02T00:15:00Z");

            const travel = yield* f.travel.set(key, {
              travelMinutes: 30,
              version: null,
              eventVersion,
            });

            yield* f.store.updateSettings(display, { ...options, version: 0 });
            yield* f.store.updateSettings(other, {
              ...options,
              version: 0,
              quietHours: { start: "23:44", end: "00:15" },
            });
            const old = yield* f.item();
            assert.equal(old.dueAt, "2026-06-01T23:45:00Z");
            assert.deepEqual(yield* f.list(other), []);
            yield* f.service.act(display, old.reminderId, "UTC", write(1, old));
            yield* f.travel.set(key, { ...travel, travelMinutes: 29 });
            assert.deepEqual(yield* f.list(), []);
            yield* f.at("2026-06-02T00:00:00Z");
            const items = yield* f.list();
            assert.deepEqual(
              items.map(({ kind }) => kind),
              ["departure", "event"],
            );
            assert.lengthOf(
              new Set([old.reminderId, ...items.map(({ reminderId }) => reminderId)]),
              3,
            );
            assert.deepEqual(yield* f.list(other), []);
            yield* f.at("2026-06-02T00:15:00Z");
            assert.deepEqual(yield* f.list(other), []);
            assert.deepEqual(yield* f.list(), []);
          }).pipe(f.withClock);
        }),
    );

    it.effect(
      "carries unfinished one-offs and cycles through midnight and gives the next cycle a new identity",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            const title = (id: string) => ({ ...taskDetails, title: id });
            yield* f.store.updateSettings(display, { ...options, version: 0 });
            yield* f.tasks.createTask("once", {
              ...title("once"),
              schedule: OnceSchedule.make({ due: date("2026-06-01") }),
            });
            yield* f.tasks.createTask("repeat", {
              ...title("repeat"),
              partsOfDay: ["evening"],
              schedule: RepeatingSchedule.make({
                start: date("2026-06-01"),
                rrule: { freq: "DAILY" },
              }),
            });
            yield* f.tasks.createTask("cycle", {
              ...title("cycle"),
              schedule: AfterCompletionSchedule.make({ start: "2026-06-01", everyDays: 1 }),
            });
            yield* f.at("2026-06-01T23:59:59Z");
            const first = yield* f.list();
            assert.sameMembers(
              first.map(({ title }) => title),
              ["once", "repeat", "cycle"],
            );
            yield* f.at("2026-06-02T00:00:00Z");
            assert.deepEqual(
              yield* f.list(),
              first.filter(({ title }) => title !== "repeat"),
            );
            const old = first.find(({ title }) => title === "cycle")!;
            const payload = write(1, old);
            yield* f.service.act(display, old.reminderId, "UTC", payload);
            yield* f.tasks.complete(
              {
                taskId: "cycle",
                occurrenceKey: "2026-06-01",
                partOfDay: null,
                memberId: null,
                status: "done",
              },
              "UTC",
            );
            yield* f.at("2026-06-03T09:00:00Z");
            const next = (yield* f.list()).find(({ title }) => title === "cycle")!;
            assert.equal(next.chore?.day, "2026-06-03");
            assert.notEqual(next.reminderId, old.reminderId);
            assert.instanceOf(
              yield* f.service.act(display, old.reminderId, "UTC", write(2, old)).pipe(Effect.flip),
              Conflict,
            );
          }).pipe(f.withClock);
        }),
    );
    it.effect(
      "keeps a checked action attached to the old chore through completion, undo and replacement",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            const taskId = "plants";
            const target = { taskId, occurrenceKey: "once", partOfDay: null, memberId: null };
            yield* f.store.updateSettings(display, { ...options, version: 0 });
            const task = yield* f.tasks.createTask(taskId, taskDetails);
            const old = yield* f.item();
            const completed = f.tasks.complete({ ...target, status: "done" }, "UTC");
            yield* f.beforeWrite(
              completed.pipe(
                Effect.andThen(f.list()),
                Effect.tap((items) => Effect.sync(() => assert.deepEqual(items, []))),
                Effect.orDie,
                Effect.asVoid,
              ),
            );
            const dismiss = write(1, old);
            const receipt = yield* f.service.act(display, old.reminderId, "UTC", dismiss);
            yield* f.tasks.undo(target, "UTC");
            assert.deepEqual(yield* f.list(), []);
            yield* f.tasks.removeTask(taskId, task.version);
            yield* f.tasks.createTask(taskId, taskDetails);
            const newItem = yield* f.item();
            assert.notEqual(newItem.reminderId, old.reminderId);
            assert.deepEqual(
              yield* f.service.act(display, old.reminderId, "UTC", dismiss),
              receipt,
            );
            assert.deepEqual(yield* f.item(), newItem);
          }).pipe(f.withClock);
        }),
    );

    it.effect(
      "uses household defaults across spring DST and both repeated display quiet hours",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            yield* f.zones.update({ version: 0, timeZone: "America/Los_Angeles" });
            yield* f.store.updateSettings(display, {
              ...options,
              version: 0,
              quietHours: { start: "01:00", end: "02:30" },
            });
            yield* f.tasks.createTask("parts", {
              ...taskDetails,
              partsOfDay: ["morning", "afternoon", "evening"],
            });
            const zone = "America/New_York";
            const list = f.service.list(display, zone);

            for (const [instant, count] of [
              ["2026-03-08T15:59:59Z", 0],
              ["2026-03-08T16:00:00Z", 1],
              ["2026-03-08T19:00:00Z", 2],
              ["2026-03-09T01:00:00Z", 3],
            ] as const) {
              yield* f.at(instant);
              const inbox = yield* list;
              assert.equal(inbox.timeZone, "America/Los_Angeles");
              assert.lengthOf(inbox.items, count);

              if (count > 0) assert.equal(inbox.items[count - 1]?.dueAt, instant);
            }

            for (const instant of ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"]) {
              yield* f.at(instant);
              assert.isTrue((yield* list).quiet);
            }

            yield* f.at("2026-11-01T07:30:00Z");
            assert.isFalse((yield* list).quiet);
            yield* f.at("2026-03-08T06:59:59Z");
            assert.isTrue((yield* list).quiet);
            yield* f.at("2026-03-08T07:00:00Z");
            assert.isFalse((yield* list).quiet);
          }).pipe(f.withClock);
        }),
    );
    it.effect("uses the compatible instant for a household chore in a DST gap or fold", () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        yield* Effect.gen(function* () {
          const zone = "America/Los_Angeles";
          yield* f.zones.update({ version: 0, timeZone: zone });
          yield* f.store.updateSettings(display, { ...options, version: 0 });

          for (const [title, local] of [
            ["Gap", "2026-03-08T02:30:00"],
            ["Fold", "2026-11-01T01:30:00"],
          ] as const) {
            yield* f.tasks.createTask(title.toLowerCase(), {
              ...taskDetails,
              title,
              schedule: OnceSchedule.make({ due: zoned(local, zone) }),
            });
          }

          yield* f.at("2026-03-08T10:29:59Z");
          assert.deepEqual(yield* f.list(), []);
          yield* f.at("2026-03-08T10:30:00Z");
          assert.equal((yield* f.item()).dueAt, "2026-03-08T10:30:00Z");
          yield* f.at("2026-11-01T08:29:59Z");
          assert.deepEqual(
            (yield* f.list()).map(({ title }) => title),
            ["Gap"],
          );
          yield* f.at("2026-11-01T08:30:00Z");
          const fold = (yield* f.list()).find(({ title }) => title === "Fold");
          assert.equal(fold?.dueAt, "2026-11-01T08:30:00Z");
          yield* f.at("2026-11-01T09:30:00Z");
          assert.deepEqual(
            (yield* f.list()).find(({ title }) => title === "Fold"),
            fold,
          );
        }).pipe(f.withClock);
      }),
    );
    it.effect(
      "finds a 24-hour event lead and keeps a checked action if quiet or expiry begins",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            yield* f.store.updateSettings(display, {
              ...options,
              version: 0,
              eventLeadMinutes: 1440,
              quietHours: { start: "08:59", end: "09:01" },
            });
            yield* f.seedEvent("2026-06-02T09:00:00Z");
            yield* f.at("2026-06-01T08:58:59Z");
            assert.deepEqual(yield* f.list(), []);
            yield* f.at("2026-06-01T09:01:00Z");
            assert.equal((yield* f.item()).dueAt, "2026-06-01T09:00:00Z");
            yield* f.at("2026-06-02T08:58:59Z");
            const checked = yield* f.item();
            const dismiss = write(1, checked);
            yield* f.beforeWrite(f.at("2026-06-02T09:00:00Z"));
            const receipt = yield* f.service.act(display, checked.reminderId, "UTC", dismiss);
            assert.equal(receipt.version, dismiss.operationId);
            assert.deepEqual(yield* f.list(), []);
            yield* f.at("2026-06-02T09:01:00Z");
            assert.deepEqual(yield* f.list(), []);
            assert.deepEqual(
              yield* f.service.act(display, checked.reminderId, "UTC", dismiss),
              receipt,
            );
          }).pipe(f.withClock);
        }),
    );
  });
});
