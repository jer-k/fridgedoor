import { recurrenceKey } from "@fridgedoor/calendar";
import { DateValue, TimeZone, ZonedValue } from "@fridgedoor/calendar/model";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  RepeatingSchedule,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { Clock, Config, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { Household } from "./household.ts";
import {
  caldavAccountsTable,
  demoInitializationTable,
  googleAccountsTable,
} from "./migrations/index.ts";
import { TaskStore } from "./tasks/store.ts";

export const DemoDataEnabled = Config.Literals(["true", "false"], "FRIDGEDOOR_DEMO_DATA");

const DemoTimeZone = Config.schema(TimeZone, "FRIDGEDOOR_DEMO_TIME_ZONE").pipe(
  Config.withDefault("America/Los_Angeles"),
);

const members = [
  { id: "demo-robin", name: "Robin", colour: "#27634c" },
  { id: "demo-jules", name: "Jules", colour: "#3979a8" },
  { id: "demo-kit", name: "Kit", colour: "#ba5c46" },
];

const seed = Effect.gen(function* () {
  const household = yield* Household;
  const tasks = yield* TaskStore;
  const timeZone = yield* DemoTimeZone;
  const now = yield* Clock.currentTimeMillis;

  const today = Temporal.Instant.fromEpochMilliseconds(now)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();

  const date = DateValue.make({ value: today.toString() });
  const day = OnceSchedule.make({ due: date });
  const daily = RepeatingSchedule.make({ start: date, rrule: { freq: "DAILY" } });

  for (const { id, ...details } of members) {
    yield* household.createMember(id, details);
  }

  const chores: ReadonlyArray<{ readonly id: string } & TaskDetails> = [
    {
      id: "demo-dishes",
      title: "Unload the dishwasher",
      assignees: ["demo-robin", "demo-jules"],
      completion: "any",
      partsOfDay: ["morning"],
      schedule: daily,
      position: 0,
    },
    {
      id: "demo-backpack",
      title: "Pack school bag",
      assignees: ["demo-kit"],
      completion: "each",
      partsOfDay: ["morning"],
      schedule: daily,
      position: 1,
    },
    {
      id: "demo-dog",
      title: "Walk the dog",
      assignees: ["demo-robin", "demo-jules"],
      completion: "each",
      partsOfDay: [],
      schedule: RepeatingSchedule.make({
        start: ZonedValue.make({ value: `${date.value}T17:30:00`, timeZone }),
        rrule: { freq: "DAILY" },
      }),
      position: 2,
    },
    {
      id: "demo-towels",
      title: "Change the hand towels",
      assignees: ["demo-jules"],
      completion: "any",
      partsOfDay: [],
      schedule: AfterCompletionSchedule.make({ start: date.value, everyDays: 3 }),
      position: 3,
    },
    {
      id: "demo-plants",
      title: "Water the porch plants",
      assignees: [],
      completion: "any",
      partsOfDay: ["afternoon"],
      schedule: day,
      position: 4,
    },
    {
      id: "demo-table",
      title: "Set the table",
      assignees: ["demo-kit"],
      completion: "any",
      partsOfDay: ["evening"],
      schedule: daily,
      position: 5,
    },
  ];

  for (const { id, ...details } of chores) {
    yield* tasks.createTask(id, details);
  }

  for (const [taskId, memberId] of [
    ["demo-dishes", "demo-robin"],
    ["demo-backpack", "demo-kit"],
  ] as const) {
    yield* tasks.complete(
      {
        taskId,
        memberId,
        occurrenceKey: recurrenceKey(date),
        partOfDay: "morning",
        status: "done",
      },
      timeZone,
    );
  }
});

/** The first startup claims the seed marker in the same transaction as all demo writes. */
export const initializeDemoData = Effect.gen(function* () {
  const enabled = yield* DemoDataEnabled.pipe(Config.withDefault("false"));
  const sql = yield* SqlClient.SqlClient;
  const household = yield* Household;
  const tasks = yield* TaskStore;

  const seeded = yield* sql.withTransaction(
    Effect.gen(function* () {
      const marker = yield* sql`
      INSERT INTO ${sql(demoInitializationTable)} (id) VALUES (1)
      ON CONFLICT (id) DO NOTHING RETURNING id
    `;

      if (marker.length === 0 || enabled === "false") return false;

      if ((yield* household.listMembers()).length > 0 || (yield* tasks.listTasks()).length > 0)
        return false;

      if ((yield* household.listCalendars()).length > 0) return false;

      const accounts = yield* sql`
      SELECT id FROM ${sql(googleAccountsTable)}
      UNION ALL SELECT id FROM ${sql(caldavAccountsTable)} LIMIT 1
    `;

      const views = yield* tasks.listViews();

      if (
        accounts.length > 0 ||
        views.length !== 2 ||
        views.some(
          ({ id, version }) =>
            version !== "initial" || (id !== "by-person" && id !== "by-time-of-day"),
        )
      )
        return false;

      yield* seed;

      return true;
    }),
  );

  if (seeded) yield* Effect.logInfo("Seeded the fridgedoor demo household");
});

export const DemoInitialization = Layer.effectDiscard(initializeDemoData).pipe(
  Layer.provide([Household.layer, TaskStore.layer]),
);
