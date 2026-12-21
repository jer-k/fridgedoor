import { NodeSyncScheduler } from "../../src/node/sync-driver.ts";
import { assert, describe, layer } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import {
  IcsFeedError,
  fetchIcsFeed,
  normalizeIcsFeedUrl,
  syncIcsFeed,
} from "@fridgedoor/calendar/sync";
import { calendar } from "@fridgedoor/calendar/testing";
import {
  Cause,
  Clock,
  ConfigProvider,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Queue,
  Stream,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { layerUrl } from "../../src/node/database.ts";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { IcsSubscriptions } from "../../src/feeds/ics-subscriptions.ts";
import { IcsFeedPolicyLive } from "../../src/node/ics-feed-network.ts";
import { SyncScheduler } from "../../src/feeds/sync-scheduler.ts";
import { googleUrl, ics, lastModified, makeFakeFeed, vevent } from "../fake-ics-feed.ts";

const options = { maxBytes: 1024, timeoutMs: 100, maxRedirects: 2 };

const range = { from: "2026-01-01T00:00:00Z", to: "2026-01-04T00:00:00Z", timeZone: "UTC" };

const snapshot = (etag: string, ...events: ReadonlyArray<string>) => ({
  kind: "snapshot" as const,
  body: ics(...events),
  etag,
});

const recurring = vevent("meeting", "Original", "RRULE:FREQ=DAILY;COUNT=3");

const override = vevent("meeting", "Moved", "RECURRENCE-ID:20260102T090000Z").replace(
  "DTSTART:20260101T090000Z",
  "DTSTART:20260102T120000Z",
);

const pgUrl = process.env["TEST_DATABASE_URL"];

const databases = [
  { dialect: "SQLite", url: ":memory:" },
  ...(pgUrl === undefined ? [] : [{ dialect: "Postgres", url: pgUrl }]),
];

describe.each(databases)("ICS subscriptions ($dialect)", ({ url }) => {
  layer(layerUrl(url, "ics_poll_recheck_test_"))((it) => {
    it.effect.each(["remove", "postpone"] as const)(
      "rechecks the ICS row after a queued %s commits",
      (change) =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const store = yield* CalendarStore;
          const id = SecureRandom.uuidV4Unsafe();

          const fake = makeFakeFeed();
          fake.replies.set(googleUrl, snapshot('"1"', recurring));

          const idleScheduler = SyncScheduler.layer({
            concurrency: 2,
            start: () => Effect.void,
            reschedule: () => Effect.void,
          });

          const services = yield* Layer.build(
            IcsSubscriptions.layer.pipe(
              Layer.provideMerge(idleScheduler),
              Layer.provideMerge(HouseholdCalendarStore.layer),
              Layer.provide(MemberStore.layer),
              Layer.provide([fake.layer, IcsFeedPolicyLive]),
            ),
          );

          const subscriptions = Context.get(services, IcsSubscriptions);
          const scheduler = Context.get(services, SyncScheduler);
          const householdCalendars = Context.get(services, HouseholdCalendarStore);

          const remove = (version: string) =>
            sql.withTransaction(
              store
                .deleteCalendar(id, version)
                .pipe(Effect.andThen(householdCalendars.removeOwner(id))),
            );

          yield* Effect.addFinalizer(() =>
            store.getCalendar(id).pipe(
              Effect.flatMap(({ version }) => remove(version)),
              Effect.ignore,
            ),
          );

          const settings = {
            value: calendar({ id }),
            source: "ics" as const,
            ownerId: null,
            url: googleUrl,
          };

          const created = yield* subscriptions.save(settings);
          const dueAt = Date.parse(created.sync?.nextAttemptAt ?? "");
          assert.isFinite(dueAt);
          yield* TestClock.setTime(dueAt);
          const requestsAtSave = fake.requests.length;

          const release = yield* Deferred.make<void>();
          const captured = yield* Deferred.make<void>();
          yield* scheduler.register({
            name: "observer after ICS",
            scheduled: () => Deferred.succeed(captured, undefined).pipe(Effect.as([])),
            poll: () => Effect.die("unexpected poll"),
          });

          const hold = yield* scheduler
            .withPermit(id)(Deferred.await(release))
            .pipe(Effect.forkScoped({ startImmediately: true }));

          const edit =
            change === "remove"
              ? scheduler.withPermit(id)(remove(created.version))
              : subscriptions
                  .save({ ...settings, pollIntervalSeconds: 20 }, created.version)
                  .pipe(Effect.asVoid);

          const committing = yield* edit.pipe(Effect.forkScoped({ startImmediately: true }));
          const step = yield* scheduler.runStep.pipe(Effect.forkScoped);
          yield* Deferred.await(captured);
          yield* Deferred.succeed(release, undefined);
          yield* Fiber.join(hold);
          yield* Fiber.join(committing);

          const next = yield* Fiber.join(step);
          assert.equal(fake.requests.length, requestsAtSave);

          if (change === "remove") assert.isNull(next);
          else assert.isAbove(next ?? 0, dueAt);
        }),
    );
  });

  layer(layerUrl(url, "ics_test_calendar_"))((it) => {
    it.effect("replaces the feed by UID, preserving versions and occurrence IDs on no-ops", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id }));
        const fake = makeFakeFeed();
        const sync = syncIcsFeed(id, googleUrl, options).pipe(Effect.provide(fake.layer));
        const stable = vevent("stable", "Unchanged");
        const removed = vevent("removed", "Will disappear");
        fake.replies.set(googleUrl, snapshot('"1"', recurring, override, stable, removed));

        const changes = yield* store.changes.pipe(Stream.toQueue({ capacity: 8 }));
        assert.equal(yield* Queue.take(changes), "ready");

        const first = yield* sync;
        assert.isTrue(first.changed);
        assert.equal(yield* Queue.take(changes), "changed");
        assert.equal(first.state.etag, '"1"');
        assert.equal(first.state.lastModified, lastModified);

        const entries = yield* store.listEvents(id);
        const before = yield* store.getCalendar(id);
        const occurrences = yield* store.occurrences(range, [id]);
        assert.lengthOf(occurrences, 5);
        assert.equal(
          occurrences.find(({ overridden }) => overridden)?.start.value,
          "2026-01-02T12:00:00Z",
        );

        yield* TestClock.adjust("1 second");

        const unchanged = yield* sync;
        assert.isFalse(unchanged.changed);
        assert.notEqual(unchanged.state.lastSyncAt, first.state.lastSyncAt);
        assert.equal(fake.requests.at(-1)?.etag, '"1"');
        assert.equal(fake.requests.at(-1)?.lastModified, lastModified);
        assert.deepEqual(yield* store.listEvents(id), entries);
        assert.deepEqual(yield* store.getCalendar(id), before);

        fake.replies.set(googleUrl, snapshot('"2"', stable, removed, recurring, override));
        assert.isFalse((yield* sync).changed);
        assert.deepEqual(yield* store.listEvents(id), entries);
        assert.deepEqual(yield* store.getCalendar(id), before);
        yield* Effect.yieldNow;
        assert.equal(yield* Queue.size(changes), 0);

        fake.replies.set(
          googleUrl,
          snapshot(
            '"3"',
            stable,
            recurring.replace("Original", "Edited"),
            vevent("added", "Added by subscription"),
          ),
        );

        assert.isTrue((yield* sync).changed);
        assert.equal(yield* Queue.take(changes), "changed");

        const updated = yield* store.listEvents(id);
        assert.deepEqual(
          updated.map(({ value }) => value.event.uid),
          ["added", "meeting", "stable"],
        );
        assert.lengthOf(
          updated.find(({ value }) => value.event.uid === "meeting")?.value.overrides ?? [],
          0,
        );
        assert.equal(
          updated.find(({ value }) => value.event.uid === "meeting")?.value.event.title,
          "Edited",
        );
        assert.notEqual(
          updated.find(({ value }) => value.event.uid === "meeting")?.version,
          entries.find(({ value }) => value.event.uid === "meeting")?.version,
        );
        assert.deepEqual(
          updated.find(({ value }) => value.event.uid === "stable"),
          entries.find(({ value }) => value.event.uid === "stable"),
        );

        const current = yield* store.occurrences(range, [id]);
        assert.isFalse(current.some(({ overridden }) => overridden));
        const unchangedIds = current.flatMap(({ id, uid }) => (uid === "added" ? [] : [id]));
        const originalIds = occurrences.flatMap(({ id, uid }) => (uid === "removed" ? [] : [id]));
        assert.sameMembers(unchangedIds, originalIds);

        fake.replies.set(googleUrl, snapshot('"4"'));
        assert.isTrue((yield* sync).changed);
        assert.deepEqual(yield* store.listEvents(id), []);
        const latest = yield* store.getCalendar(id);
        yield* store.deleteCalendar(id, latest.version);
      }),
    );

    it.effect(
      "records safe fetch and parse failures and leaves the last good snapshot intact",
      () =>
        Effect.gen(function* () {
          const store = yield* CalendarStore;
          const id = SecureRandom.uuidV4Unsafe();
          const initial = yield* store.createCalendar(calendar({ id }));
          const seed = makeFakeFeed();
          seed.replies.set(googleUrl, snapshot('"1"', recurring));
          const good = yield* syncIcsFeed(id, googleUrl, options).pipe(Effect.provide(seed.layer));
          const before = yield* store.listEvents(id);

          const cases = [
            { kind: "network", reply: { kind: "network" } },
            { kind: "http", reply: { kind: "status", status: 404 } },
            { kind: "http", reply: { kind: "status", status: 500 } },
            { kind: "http", reply: { kind: "status", status: 206 } },
            { kind: "redirect", reply: { kind: "redirect", location: googleUrl } },
            { kind: "url", reply: { kind: "redirect", location: "file:///fixture.ics" } },
            { kind: "tooLarge", reply: { kind: "oversized" } },
            { kind: "tooLarge", reply: { kind: "oversizedHeader" } },
            { kind: "timeout", reply: { kind: "hang" } },
            { kind: "timeout", reply: { kind: "hangBody" } },
            { kind: "parse", reply: { kind: "snapshot", body: "Invalid ICS", etag: '"2"' } },
            {
              kind: "parse",
              reply: snapshot(
                '"2"',
                vevent("added", "Added"),
                vevent("invalid", "Invalid end", "DTEND:20251201T090000Z"),
              ),
            },
          ] as const;

          for (const [index, { kind, reply }] of cases.entries()) {
            const arrived = yield* Deferred.make<void>();
            const fake = makeFakeFeed(() => Deferred.doneUnsafe(arrived, Effect.void));
            fake.replies.set(googleUrl, reply);

            const fiber = yield* syncIcsFeed(id, googleUrl, options).pipe(
              Effect.provide(fake.layer),
              Effect.flip,
              Effect.forkChild,
            );

            yield* Deferred.await(arrived);

            if (kind === "timeout") yield* TestClock.adjust(options.timeoutMs);

            const failure = yield* Fiber.join(fiber);
            assert.instanceOf(failure, IcsFeedError);

            if (!(failure instanceof IcsFeedError)) return;

            assert.equal(failure.kind, kind);
            assert.notInclude(failure.message, googleUrl);
            assert.isTrue(fake.requests.every(({ signal }) => signal.aborted));

            if (kind === "redirect") assert.lengthOf(fake.requests, 3);

            const state = yield* store.getSyncState(id);
            assert.equal(state?.value.etag, '"1"');
            assert.equal(state?.value.lastModified, lastModified);
            assert.equal(state?.value.lastSyncAt, good.state.lastSyncAt);
            assert.equal(state?.value.lastError, failure.message);
            assert.equal(state?.value.failureCount, index + 1);
            assert.deepEqual(yield* store.listEvents(id), before);
          }

          const recovered = yield* syncIcsFeed(id, googleUrl, options).pipe(
            Effect.provide(seed.layer),
          );

          assert.isFalse(recovered.changed);
          assert.equal(recovered.state.failureCount, 0);
          assert.isNull(recovered.state.lastError);
          const current = yield* store.getCalendar(id);
          assert.notEqual(current.version, initial.version);
          yield* store.deleteCalendar(id, current.version);
        }),
    );

    it.effect("keeps transport defects out of the feed failure state", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        const { version } = yield* store.createCalendar(calendar({ id }));
        yield* Effect.addFinalizer(() => store.deleteCalendar(id, version).pipe(Effect.ignore));
        const defect = new Error("Unexpected transport defect");
        const transport = HttpClient.make(() => Effect.die(defect));

        const result = yield* syncIcsFeed(id, googleUrl, options).pipe(
          Effect.provideService(HttpClient.HttpClient, transport),
          Effect.exit,
        );

        assert.isTrue(Exit.isFailure(result));

        if (Exit.isFailure(result)) {
          assert.strictEqual(result.cause.reasons.find(Cause.isDieReason)?.defect, defect);
        }

        assert.isNull(yield* store.getSyncState(id));
      }),
    );

    it.effect("follows a bounded relative redirect and normalizes both webcal schemes", () =>
      Effect.gen(function* () {
        const fake = makeFakeFeed();
        const from = "https://ical.example.test/start";
        const to = "https://ical.example.test/calendar/feed.ics";
        fake.replies.set(from, { kind: "redirect", location: "/calendar/feed.ics" });
        fake.replies.set(to, snapshot('"1"', vevent("redirected", "Example")));

        const response = yield* fetchIcsFeed(from, options).pipe(Effect.provide(fake.layer));

        assert.equal(response.kind, "snapshot");
        assert.deepEqual(
          fake.requests.map(({ url }) => url),
          [from, to],
        );
        assert.equal(
          yield* normalizeIcsFeedUrl("webcals://ical.example.test/feed.ics"),
          "https://ical.example.test/feed.ics",
        );
        assert.equal(
          yield* normalizeIcsFeedUrl("webcal://ical.example.test/feed.ics"),
          "https://ical.example.test/feed.ics",
        );
      }),
    );

    it.effect("sends validators only to the exact URL that issued them", () =>
      Effect.gen(function* () {
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* store.createCalendar(calendar({ id }));
        yield* Effect.addFinalizer(() =>
          store.getCalendar(id).pipe(
            Effect.flatMap(({ version }) => store.deleteCalendar(id, version)),
            Effect.ignore,
          ),
        );
        const fake = makeFakeFeed();
        const from = "https://ical.example.test/feed";
        const a = "https://ical.example.test/a";
        const b = "https://ical.example.test/b";
        const other = "https://feeds.example.test/b";
        const sync = syncIcsFeed(id, from, options).pipe(Effect.provide(fake.layer));

        fake.replies.set(from, { kind: "redirect", location: "/a" });
        fake.replies.set(a, snapshot('"shared"', vevent("a", "First resource")));
        yield* sync;

        fake.replies.set(from, { kind: "redirect", location: "/b" });
        fake.replies.set(b, snapshot('"shared"', vevent("b", "Second resource")));
        assert.isTrue((yield* sync).changed);
        assert.isUndefined(fake.requests.at(-1)?.etag);
        assert.isUndefined(fake.requests.at(-1)?.lastModified);
        assert.deepEqual(
          (yield* store.listEvents(id)).map(({ value }) => value.event.uid),
          ["b"],
        );

        fake.replies.set(from, { kind: "redirect", location: other });
        fake.replies.set(other, snapshot('"shared"', vevent("other", "Cross-origin resource")));
        assert.isTrue((yield* sync).changed);
        assert.isUndefined(fake.requests.at(-1)?.etag);

        assert.isFalse((yield* sync).changed);
        assert.deepEqual(
          fake.requests.slice(-2).map(({ url, etag, lastModified }) => [url, etag, lastModified]),
          [
            [from, undefined, undefined],
            [other, '"shared"', lastModified],
          ],
        );
        assert.equal((yield* store.getSyncState(id))?.value.effectiveUrl, other);
      }),
    );

    it.effect("reschedules a committed subscription even if the save is interrupted", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const store = yield* CalendarStore;
        const id = SecureRandom.uuidV4Unsafe();
        yield* Effect.addFinalizer(() =>
          store.getCalendar(id).pipe(
            Effect.flatMap(({ version }) => store.deleteCalendar(id, version)),
            Effect.ignore,
          ),
        );

        const fake = makeFakeFeed();
        fake.replies.set(googleUrl, snapshot('"1"', recurring));

        let scheduled: number | null = null;

        const scheduler = SyncScheduler.layer({
          concurrency: 2,
          start: () => Effect.void,
          reschedule: (nextDue) =>
            Effect.gen(function* () {
              scheduled = yield* nextDue;
            }),
        });

        const services = yield* Layer.build(
          IcsSubscriptions.layer.pipe(
            Layer.provide(scheduler),
            Layer.provide([HouseholdCalendarStore.layer, MemberStore.layer]),
            Layer.provide(fake.layer),
            Layer.provide(IcsFeedPolicyLive),
          ),
        );

        const subscriptions = Context.get(services, IcsSubscriptions);
        const committed = yield* Deferred.make<void>();
        const release = yield* Deferred.make<void>();

        const save = yield* sql
          .withTransaction(
            Effect.gen(function* () {
              yield* sql.afterCommit(
                Deferred.succeed(committed, undefined).pipe(
                  Effect.andThen(Deferred.await(release)),
                ),
              );

              yield* subscriptions.save({
                value: calendar({ id }),
                source: "ics",
                ownerId: null,
                url: googleUrl,
              });
            }),
          )
          .pipe(Effect.forkScoped);

        yield* Deferred.await(committed);
        const scheduledAtCommit = scheduled;
        yield* Fiber.interrupt(save).pipe(Effect.forkScoped({ startImmediately: true }));
        yield* Deferred.succeed(release, undefined);

        const exit = yield* Fiber.await(save);
        assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
        assert.strictEqual((yield* store.getCalendar(id)).value.id, id);
        assert.isNull(scheduledAtCommit);
        assert.isNumber(scheduled);
      }),
    );

    it.effect(
      "polls at the configured interval, backs off, recovers, and stops when its scope closes",
      () =>
        Effect.gen(function* () {
          const store = yield* CalendarStore;
          const sql = yield* SqlClient.SqlClient;

          const householdCalendars = yield* HouseholdCalendarStore.pipe(
            Effect.provide(HouseholdCalendarStore.layer),
          );

          const id = SecureRandom.uuidV4Unsafe();

          const cleanup = (id: string) =>
            Effect.addFinalizer(() =>
              sql
                .withTransaction(
                  Effect.gen(function* () {
                    const current = yield* store.getCalendar(id);
                    yield* store.deleteCalendar(id, current.version);
                    yield* householdCalendars.removeOwner(id);
                  }),
                )
                .pipe(Effect.ignore),
            );

          yield* cleanup(id);

          const arrivals = yield* Queue.unbounded<string>();
          const fake = makeFakeFeed(({ url }) => Queue.offerUnsafe(arrivals, url));

          const worker = IcsSubscriptions.layer.pipe(
            Layer.provideMerge(NodeSyncScheduler),
            Layer.provideMerge([HouseholdCalendarStore.layer, MemberStore.layer]),
            Layer.provide(fake.layer),
            Layer.provide(IcsFeedPolicyLive),
            Layer.provide(
              ConfigProvider.layer(
                ConfigProvider.fromUnknown({ CALENDAR_ICS_POLL_INTERVAL_SECONDS: 10 }),
              ),
            ),
          );

          const slowRequest = yield* Effect.scoped(
            Effect.gen(function* () {
              const services = yield* Layer.build(worker);
              const subscriptions = Context.get(services, IcsSubscriptions);
              const scheduler = Context.get(services, SyncScheduler);
              const householdCalendars = Context.get(services, HouseholdCalendarStore);

              const settings = {
                value: calendar({ id }),
                source: "ics" as const,
                ownerId: null,
                url: googleUrl,
              };

              const feed = snapshot(
                '"1"',
                "X-FEED-NAME:Original metadata",
                "BEGIN:VJOURNAL",
                "X-JOURNAL:From the feed",
                "END:VJOURNAL",
                recurring,
              );

              fake.replies.set(googleUrl, feed);

              const created = yield* subscriptions.save(settings);
              assert.equal(yield* Queue.take(arrivals), googleUrl);

              const advanceToPoll = Effect.fn(function* (
                next: string | null | undefined,
                address = googleUrl,
              ) {
                assert.isString(next);

                if (next == null) return;

                const now = yield* Clock.currentTimeMillis;
                const delay = Date.parse(next) - now;
                assert.isAbove(delay, 0);
                yield* TestClock.adjust(delay - 1);
                assert.equal(yield* Queue.size(arrivals), 0);

                for (let tick = 0; tick < 20 && (yield* Queue.size(arrivals)) === 0; tick++) {
                  yield* TestClock.adjust("1 second");
                  yield* TestClock.withLive(Effect.sleep("2 millis"));
                }

                assert.equal(yield* Queue.size(arrivals), 1);
                assert.equal(yield* Queue.take(arrivals), address);
              });

              assert.equal(created.sync?.pollIntervalSeconds, 10);
              assert.approximately(
                Date.parse(created.sync?.nextAttemptAt ?? "") - (yield* Clock.currentTimeMillis),
                10_000,
                1000,
              );

              const updated = yield* subscriptions.save(
                { ...settings, pollIntervalSeconds: 20 },
                created.version,
              );

              assert.equal(fake.requests.length, 1);
              assert.equal(updated.sync?.pollIntervalSeconds, 20);
              yield* advanceToPoll(updated.sync?.nextAttemptAt);
              yield* scheduler.withPermit(id)(Effect.void);
              assert.equal(fake.requests.at(-1)?.etag, '"1"');
              const exported = yield* store.exportIcs(id);
              assert.include(exported, "X-FEED-NAME:Original metadata");
              assert.include(exported, "X-JOURNAL:From the feed");

              const healthy = yield* subscriptions.save(
                { ...settings, pollIntervalSeconds: 10 },
                updated.version,
              );

              const householdChanges = yield* HouseholdChanges;
              const changes = yield* householdChanges.changes.pipe(Stream.toQueue({ capacity: 8 }));
              assert.equal(yield* Queue.take(changes), "ready");

              const blocked = "http://[::ffff:127.0.0.1]/private-redirect.ics";
              fake.replies.set(googleUrl, { kind: "redirect", location: blocked });

              yield* advanceToPoll(healthy.sync?.nextAttemptAt);
              yield* scheduler.withPermit(id)(Effect.void);
              assert.equal(yield* Queue.take(changes), "changed");
              const failed = yield* householdCalendars.get(id);
              const state = yield* store.getSyncState(id);

              assert.equal(state?.value.failureCount, 1);
              assert.equal(failed.sync?.lastError, "Feed destination is on a blocked network");
              assert.notInclude(JSON.stringify(failed), "private-redirect");
              assert.notInclude(JSON.stringify(state?.value.lastError), "private-redirect");
              assert.equal(fake.requests.at(-1)?.url, googleUrl);
              assert.approximately(
                Date.parse(failed.sync?.nextAttemptAt ?? "") - (yield* Clock.currentTimeMillis),
                20_000,
                3500,
              );

              fake.replies.set(googleUrl, { kind: "network" });
              yield* advanceToPoll(failed.sync?.nextAttemptAt);
              yield* scheduler.withPermit(id)(Effect.void);
              assert.equal(yield* Queue.take(changes), "changed");
              const secondFailure = yield* householdCalendars.get(id);

              assert.equal((yield* store.getSyncState(id))?.value.failureCount, 2);
              assert.approximately(
                Date.parse(secondFailure.sync?.nextAttemptAt ?? "") -
                  (yield* Clock.currentTimeMillis),
                40_000,
                5500,
              );

              fake.replies.set(googleUrl, snapshot('"1"', recurring));
              yield* advanceToPoll(secondFailure.sync?.nextAttemptAt);
              yield* scheduler.withPermit(id)(Effect.void);
              assert.equal(yield* Queue.take(changes), "changed");
              const recovered = yield* householdCalendars.get(id);

              assert.isNull(recovered.sync?.lastError);
              assert.equal((yield* store.getSyncState(id))?.value.failureCount, 0);
              assert.approximately(
                Date.parse(recovered.sync?.nextAttemptAt ?? "") - (yield* Clock.currentTimeMillis),
                10_000,
                2500,
              );

              fake.replies.set(googleUrl, { kind: "hang" });
              yield* advanceToPoll(recovered.sync?.nextAttemptAt);
              const slow = fake.requests.at(-1);
              assert.isFalse(slow?.signal.aborted);

              const nextId = SecureRandom.uuidV4Unsafe();
              const address = "https://calendar.example.test/next.ics";
              fake.replies.set(address, snapshot('"next"', vevent("next", "Another calendar")));

              const next = yield* subscriptions.save({
                ...settings,
                value: calendar({ id: nextId }),
                url: address,
              });

              yield* cleanup(nextId);
              assert.equal(yield* Queue.take(arrivals), address);

              yield* advanceToPoll(next.sync?.nextAttemptAt, address);
              yield* scheduler.withPermit(nextId)(Effect.void);
              assert.equal(fake.requests.at(-1)?.etag, '"next"');
              assert.isFalse(slow?.signal.aborted);

              return slow;
            }),
          );

          assert.isTrue(slowRequest?.signal.aborted);
          const requests = fake.requests.length;
          yield* TestClock.adjust("1 minute");
          assert.equal(fake.requests.length, requests);
        }),
    );
  });
});
