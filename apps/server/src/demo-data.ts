import { recurrenceKey } from "@fridgedoor/calendar";
import {
  DateValue,
  TimeZone,
  ZonedValue,
  type Calendar,
  type Event,
} from "@fridgedoor/calendar/model";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import {
  AfterCompletionSchedule,
  OnceSchedule,
  RepeatingSchedule,
  type TaskDetails,
} from "@fridgedoor/domain/tasks";
import { Clock, Config, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import { PreparationLinksFollowReorders } from "./departure-preparation/store.ts";
import { HouseholdCalendarStore } from "./calendars/store.ts";
import { MemberStore } from "./members/store.ts";
import {
  caldavAccountsTable,
  demoInitializationTable,
  googleAccountsTable,
  membersTable,
  tasksTable,
} from "./migrations/index.ts";
import { previewCalendar, previewCalendarId } from "./preview-calendar.ts";
import { TaskStore } from "./tasks/store.ts";

export const DemoDataEnabled = Config.Literals(["true", "false"], "FRIDGEDOOR_DEMO_DATA");

const DemoTimeZone = Config.schema(TimeZone, "FRIDGEDOOR_DEMO_TIME_ZONE").pipe(
  Config.withDefault("America/Los_Angeles"),
);

const robin = { id: "demo-robin", name: "Robin", colour: "#27634c" };

const jules = { id: "demo-jules", name: "Jules", colour: "#3979a8" };

const kit = { id: "demo-kit", name: "Kit", colour: "#ba5c46" };

const seedCalendars = Effect.fnUntraced(function* (date: typeof DateValue.Type, timeZone: string) {
  const householdCalendars = yield* HouseholdCalendarStore;
  const store = yield* CalendarStore;
  const at = (time: string) => ZonedValue.make({ value: `${date.value}T${time}:00`, timeZone });

  const calendars: ReadonlyArray<
    Omit<Calendar, "timeZone"> & {
      readonly ownerId: string | null;
      readonly events: ReadonlyArray<Omit<Event, "calendarId">>;
    }
  > = [
    {
      id: "demo-family-calendar",
      name: "Family",
      colour: "#6a5295",
      ownerId: null,
      events: [
        {
          uid: "demo-library-swap",
          title: "Library book swap",
          start: date,
          duration: "P1D",
          rrule: { freq: "WEEKLY" },
          location: "Neighborhood library",
          description: "Bring a book to trade from the basket by the door.",
        },
        {
          uid: "demo-family-dinner",
          title: "Family dinner",
          start: at("18:30"),
          duration: "PT45M",
          rrule: { freq: "DAILY" },
          location: "Home",
        },
      ],
    },
    {
      ...robin,
      id: "demo-robin-calendar",
      ownerId: robin.id,
      events: [
        {
          uid: "demo-morning-walk",
          title: "Morning walk",
          start: at("07:30"),
          duration: "PT30M",
          rrule: { freq: "DAILY" },
          location: "Neighborhood park",
        },
      ],
    },
    {
      ...jules,
      id: "demo-jules-calendar",
      ownerId: jules.id,
      events: [
        {
          uid: "demo-community-garden",
          title: "Community garden",
          start: at("12:15"),
          duration: "PT1H",
          rrule: { freq: "WEEKLY" },
          description: "Bring gloves and check the seedlings in the raised beds.",
        },
      ],
    },
    {
      ...kit,
      id: "demo-kit-calendar",
      ownerId: kit.id,
      events: [
        {
          uid: "demo-reading-challenge",
          title: "Reading challenge",
          start: date,
          duration: "P1D",
          rrule: { freq: "DAILY", count: 14 },
          description: "Read for 20 minutes and add a sticker to the reading chart.",
        },
        {
          uid: "demo-piano-practice",
          title: "Piano practice",
          start: at("16:00"),
          duration: "PT30M",
          rrule: { freq: "DAILY" },
        },
      ],
    },
  ];

  for (const { ownerId, events, ...calendar } of calendars) {
    yield* store.createCalendar({ ...calendar, timeZone });
    yield* householdCalendars.setOwner(calendar.id, ownerId, "local");

    for (const event of events) {
      yield* store.createEvent({ event: { ...event, calendarId: calendar.id }, overrides: [] });
    }
  }
});

const seedPreviewCalendar = Effect.gen(function* () {
  const store = yield* CalendarStore;
  const householdCalendars = yield* HouseholdCalendarStore;
  const { calendar, events } = previewCalendar();

  const created = yield* store
    .createCalendar(calendar)
    .pipe(Effect.catchTag("StaleWrite", () => Effect.succeed(undefined)));

  if (!created) return;

  yield* householdCalendars.setOwner(calendar.id, null, "google");

  for (const event of events) yield* store.createEvent({ event, overrides: [] });
});

/** Older demos have the initialization marker and starter chores but may have no calendars. */
const backfillPreviewCalendar = Effect.gen(function* () {
  const store = yield* CalendarStore;

  const existing = yield* store
    .getCalendar(previewCalendarId)
    .pipe(Effect.catchTag("NotFound", () => Effect.succeed(undefined)));

  if (existing) return;

  const sql = yield* SqlClient.SqlClient;

  const demo = yield* sql`
    SELECT 1 WHERE EXISTS (
      SELECT 1 FROM ${sql(membersTable)} WHERE id IN (${robin.id}, ${jules.id}, ${kit.id})
    ) AND EXISTS (
      SELECT 1 FROM ${sql(tasksTable)} WHERE id IN ('demo-dishes', 'demo-backpack', 'demo-dog', 'demo-towels', 'demo-plants', 'demo-table')
    )
  `;

  if (demo.length > 0) yield* seedPreviewCalendar;
});

const seed = Effect.gen(function* () {
  const memberStore = yield* MemberStore;
  const tasks = yield* TaskStore;
  const timeZone = yield* DemoTimeZone;
  const now = yield* Clock.currentTimeMillis;

  const today = Temporal.Instant.fromEpochMilliseconds(now)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();

  const date = DateValue.make({ value: today.toString() });
  const day = OnceSchedule.make({ due: date });
  const daily = RepeatingSchedule.make({ start: date, rrule: { freq: "DAILY" } });

  for (const { id, ...details } of [robin, jules, kit]) {
    yield* memberStore.create(id, details);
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

  yield* seedCalendars(date, timeZone);
});

/** The first startup claims the seed marker in the same transaction as all demo writes. */
export const initializeDemoData = Effect.gen(function* () {
  const enabled = yield* DemoDataEnabled.pipe(Config.withDefault("false"));
  const sql = yield* SqlClient.SqlClient;
  const householdCalendars = yield* HouseholdCalendarStore;
  const memberStore = yield* MemberStore;
  const tasks = yield* TaskStore;

  const seeded = yield* sql.withTransaction(
    Effect.gen(function* () {
      const marker = yield* sql`
      INSERT INTO ${sql(demoInitializationTable)} (id) VALUES (1)
      ON CONFLICT (id) DO NOTHING RETURNING id
    `;

      if (enabled === "false") return false;

      const preview = yield* Config.Literals(
        ["true", "false", "backfill"],
        "FRIDGEDOOR_PREVIEW_CALENDAR",
      ).pipe(Config.withDefault("false"));

      if (marker.length === 0) {
        if (preview === "backfill") yield* backfillPreviewCalendar;

        return false;
      }

      if ((yield* memberStore.list()).length > 0 || (yield* tasks.listTasks()).length > 0)
        return false;

      if ((yield* householdCalendars.list()).length > 0) return false;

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

      if (preview !== "false") yield* seedPreviewCalendar;

      return true;
    }),
  );

  if (seeded) yield* Effect.logInfo("Seeded the fridgedoor demo household");
});

export const DemoInitialization = Layer.effectDiscard(initializeDemoData).pipe(
  Layer.provide([HouseholdCalendarStore.layer, MemberStore.layer, TaskStore.layer]),
  Layer.provide(PreparationLinksFollowReorders),
);
