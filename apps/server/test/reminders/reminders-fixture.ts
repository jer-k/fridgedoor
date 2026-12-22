import { assert } from "@effect/vitest";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { calendar, event, utc } from "@fridgedoor/calendar/testing";
import { defaultReminderOptions, type Reminder } from "@fridgedoor/domain/reminders";
import { OnceSchedule, type TaskDetails } from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer, Ref } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../../src/changes/household-changes.ts";
import { PreparationLinksFollowReorders } from "../../src/departure-preparation/store.ts";
import { HouseholdTimeZoneStore } from "../../src/household-time-zone/store.ts";
import { layerUrl } from "../../src/node/database.ts";
import {
  reminderActionsTable,
  reminderReceiptsTable,
  reminderSettingsTable,
} from "../../src/reminders/migration.ts";
import { ReminderService } from "../../src/reminders/service.ts";
import { ReminderStore } from "../../src/reminders/store.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { TravelService } from "../../src/travel/service.ts";
import { isolatedPostgresUrl } from "../isolated-postgres.ts";

class Publications extends Context.Service<Publications, Ref.Ref<number>>()(
  "test/ReminderChanges",
) {}

const counted = Layer.effect(
  HouseholdChanges,
  Effect.gen(function* () {
    const source = yield* HouseholdChanges;
    const changes = yield* Publications;
    const sql = yield* SqlClient.SqlClient;

    return {
      ...source,
      notify: source.notify.pipe(
        Effect.andThen(sql.afterCommit(Ref.update(changes, (n) => n + 1))),
      ),
    };
  }),
);

class BeforeWrite extends Context.Service<BeforeWrite, Ref.Ref<Effect.Effect<void>>>()(
  "test/ReminderBeforeWrite",
) {}

const observedStore = Layer.effect(
  ReminderStore,
  Effect.gen(function* () {
    const store = yield* ReminderStore;
    const hook = yield* BeforeWrite;

    return {
      ...store,
      setAction: (...args: Parameters<typeof store.setAction>) =>
        Ref.get(hook).pipe(Effect.flatten, Effect.andThen(store.setAction(...args))),
    };
  }),
).pipe(Layer.provide(ReminderStore.layer));

const stores = (url: string) =>
  ReminderService.layer.pipe(
    Layer.provideMerge(observedStore),
    Layer.provideMerge(
      Layer.mergeAll(TravelService.layer, HouseholdTimeZoneStore.layer, TaskStore.layer),
    ),
    Layer.provide(PreparationLinksFollowReorders),
    Layer.provide(counted),
    Layer.provideMerge(Layer.effect(Publications, Ref.make(0))),
    Layer.provideMerge(Layer.effect(BeforeWrite, Ref.make(Effect.void))),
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

export const initialTime = "2026-06-01T09:00:00.127Z";

export const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const display = uuid(100);

export const other = uuid(101);

export const options = { ...defaultReminderOptions, enabled: true };

export const taskDetails = {
  title: "Water the plants",
  assignees: [],
  partsOfDay: [],
  completion: "any",
  schedule: OnceSchedule.make({}),
  position: 0,
} satisfies TaskDetails;

export const write = (
  n: number,
  { version }: typeof Reminder.Type,
  action: "snooze" | "dismiss" = "dismiss",
) => ({ operationId: uuid(n), version, action });

export const fixture = Effect.fnUntraced(function* () {
  const sql = yield* SqlClient.SqlClient;
  const service = yield* ReminderService;
  const store = yield* ReminderStore;
  const tasks = yield* TaskStore;
  const zones = yield* HouseholdTimeZoneStore;
  const travel = yield* TravelService;
  const calendars = yield* CalendarStore;
  const changes = yield* Publications;
  const hook = yield* BeforeWrite;
  const wall = yield* Ref.make(Date.parse(initialTime));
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

  const list = (id = display, zone = "UTC") =>
    service.list(id, zone).pipe(Effect.map(({ items }) => items));

  const item = Effect.fnUntraced(function* (id = display, zone = "UTC") {
    const items = yield* list(id, zone);
    assert.lengthOf(items, 1);

    return items[0]!;
  });

  const seedEvent = Effect.fnUntraced(function* (start = "2026-06-01T09:14:00Z") {
    const key = { calendarId: "home", uid: "swim" };
    yield* calendars.createCalendar(calendar({ id: key.calendarId }));

    const series = yield* calendars.createEvent({
      event: event({ ...key, start: utc(start) }),
      overrides: [],
    });

    return { key, ...series };
  });

  const rows = Effect.gen(function* () {
    const tables = yield* Effect.forEach(
      [reminderSettingsTable, reminderActionsTable, reminderReceiptsTable],
      (name) =>
        sql`SELECT * FROM ${sql(name)}`.pipe(
          Effect.map((rows) => rows.map((row) => JSON.stringify(row)).sort()),
        ),
    );

    return { tables, changes: yield* Ref.get(changes) };
  });

  return {
    sql,
    service,
    store: { getSettings: store.getSettings, updateSettings: store.updateSettings },
    tasks: {
      createTask: tasks.createTask,
      complete: tasks.complete,
      undo: tasks.undo,
      removeTask: tasks.removeTask,
    },
    zones,
    travel,
    calendars,
    list,
    item,
    seedEvent,
    rows,
    changes: Ref.get(changes),
    beforeWrite: (effect: Effect.Effect<void>) => Ref.set(hook, effect),
    withClock: Effect.provideService(Clock.Clock, clock),
    at: (iso: string) => Ref.set(wall, Date.parse(iso)),
  };
});
