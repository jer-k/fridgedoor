import { assert } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar, event, utc } from "@fridgedoor/calendar/testing";
import {
  PreparationLink,
  type PreparationChecklist,
  type PreparationChoicesAvailable,
} from "@fridgedoor/domain/departure-preparation";
import { Clock, Context, Effect, Layer, Predicate, Ref } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { HouseholdCalendarStore } from "../../src/calendars/store.ts";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import {
  DeparturePreparationStore,
  PreparationLinksFollowReorders,
} from "../../src/departure-preparation/store.ts";
import { MemberStore } from "../../src/members/store.ts";
import { layerUrl } from "../../src/node/database.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { TravelService } from "../../src/travel/service.ts";
import { ada, taskDetails, timeZone } from "../allowances/allowances-fixture.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/DeparturePublications",
) {}

const countedChanges = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const changes = yield* HouseholdChanges;
    const count = yield* Publications;
    const sql = yield* SqlClient.SqlClient;

    return {
      ...changes,
      notify: changes.notify.pipe(Effect.andThen(sql.afterCommit(Ref.update(count, (n) => n + 1)))),
    };
  }),
);

const stores = (url: string) =>
  DeparturePreparationStore.layer.pipe(
    Layer.provideMerge(Layer.mergeAll(TaskStore.layer, MemberStore.layer, TravelService.layer)),
    Layer.provideMerge(HouseholdCalendarStore.layer),
    Layer.provide(PreparationLinksFollowReorders),
    Layer.provide(countedChanges),
    Layer.provideMerge(Layer.effect(Publications, Ref.make(0))),
    Layer.provideMerge(layerUrl(url)),
  );

const pg = process.env["TEST_DATABASE_URL"];

export const databases = [
  { dialect: "SQLite", fixtureLayer: stores(":memory:") },
  ...(pg === undefined
    ? []
    : [
        {
          dialect: "Postgres",
          fixtureLayer: Layer.unwrap(Effect.map(isolatedPostgresUrl(pg), stores)),
        },
      ]),
];

export const firstEvent = { calendarId: "home", uid: "a" };

export const secondEvent = { calendarId: "home", uid: "b" };

export const chore = { ...taskDetails, title: "Pack bag", partsOfDay: [] };

export const slot = {
  taskId: "bag",
  memberId: ada.id,
  occurrenceKey: "once",
  partOfDay: null,
} as const;

export const before = Date.parse("2026-01-01T07:00:00Z");

export const cutoff = Date.parse("2026-01-01T08:40:00Z");

type Key = typeof firstEvent;

export const completion = (
  { departure, eventVersion, travelVersion, items }: typeof PreparationChecklist.Type,
  status: "done" | "pending",
) => {
  const [item] = items;
  assert.isDefined(item);

  return {
    key: { calendarId: departure.calendarId, uid: departure.uid, linkId: item.linkId },
    request: {
      eventVersion,
      travelVersion,
      target: item.target,
      observed: { status: item.status, slotVersion: item.slotVersion },
      timeZone,
      status,
      operationId: SecureRandom.uuidV4Unsafe(),
    },
  };
};

export const fixture = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const calendarStore = yield* CalendarStore;
  const preparation = yield* DeparturePreparationStore;
  const tasks = yield* TaskStore;
  const members = yield* MemberStore;
  const travel = yield* TravelService;
  const householdCalendars = yield* HouseholdCalendarStore;
  const count = yield* Publications;
  const wall = yield* Ref.make(before);
  const live = yield* Clock.Clock;

  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => Ref.getUnsafe(wall),
    currentTimeMillis: Ref.get(wall),
    currentTimeNanosUnsafe: () => BigInt(Ref.getUnsafe(wall)) * 1_000_000n,
    currentTimeNanos: Effect.map(Ref.get(wall), (ms) => BigInt(ms) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: live.monotonicTimeNanos,
    sleep: (duration) => live.sleep(duration),
  };

  const withClock = Effect.provideService(Clock.Clock, clock);

  const createEvent = Effect.fnUntraced(function* (key: Key) {
    const saved = yield* calendarStore.createEvent({
      event: event({ ...key, start: utc("2026-01-01T09:00:00Z") }),
      overrides: [],
    });

    const setting = yield* travel.set(key, {
      eventVersion: saved.version,
      version: null,
      travelMinutes: 20,
    });

    return { saved, setting };
  });

  yield* calendarStore.createCalendar(calendar({ id: firstEvent.calendarId }));
  yield* createEvent(firstEvent);
  yield* createEvent(secondEvent);
  const { version: memberVersion } = yield* members.create(ada.id, ada);
  const task = yield* tasks.createTask(slot.taskId, chore);

  const read = (key = firstEvent) =>
    preparation.get(key).pipe(
      withClock,
      Effect.map((result) => {
        if (!Predicate.isTagged(result, "Available"))
          throw new Error(`Preparation unavailable: ${result.reason}`);

        return result;
      }),
    );

  const choose = (key = firstEvent) =>
    preparation.choices(key, { timeZone }).pipe(
      withClock,
      Effect.map((result) => {
        if (!Predicate.isTagged(result, "Available"))
          throw new Error(`Preparation unavailable: ${result.reason}`);

        return result;
      }),
    );

  const request = ({
    eventVersion,
    travelVersion,
    version,
    choices,
  }: typeof PreparationChoicesAvailable.Type) => {
    const [choice] = choices;
    assert.isDefined(choice);

    return {
      eventVersion,
      travelVersion,
      version,
      change: PreparationLink.make({ target: choice.target, timeZone }),
    };
  };

  const link = (key = firstEvent) =>
    choose(key).pipe(
      Effect.flatMap((choices) => preparation.change(key, request(choices))),
      withClock,
    );

  return {
    sql,
    calendarStore,
    householdCalendars,
    preparation,
    travel,
    memberVersion,
    task,
    publications: Ref.get(count),
    at: (ms: number) => Ref.set(wall, ms),
    withClock,
    createEvent,
    read,
    choose,
    request,
    link,
  };
});
