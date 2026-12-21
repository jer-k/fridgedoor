import { CalendarStore } from "@fridgedoor/calendar/sql";
import { maxTravelMinutes } from "@fridgedoor/domain/calendar";
import type {
  Reminder,
  ReminderActionWrite,
  ReminderInbox,
  ReminderQuietHours,
} from "@fridgedoor/domain/reminders";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { partOfDayEndHour } from "@fridgedoor/domain/tasks";
import { Clock, Context, Effect, Layer } from "effect";
import { Digest } from "effect/crypto";
import { HouseholdTimeZoneStore } from "../household-time-zone/store.ts";
import { TaskStore } from "../tasks/store.ts";
import { TravelService } from "../travel/service.ts";
import { ReminderStore } from "./store.ts";

type Item = typeof Reminder.Type;

const compare = Temporal.Instant.compare;

const before = (a: Temporal.Instant, b: Temporal.Instant) => compare(a, b) < 0;

function isQuiet(hours: typeof ReminderQuietHours.Type | null, local: Temporal.PlainTime) {
  if (hours === null) return false;

  const minute = local.toString({ smallestUnit: "minute" });
  const afterStart = minute >= hours.start;
  const beforeEnd = minute < hours.end;

  return hours.start < hours.end ? afterStart && beforeEnd : afterStart || beforeEnd;
}

const choreHour = {
  morning: 9,
  afternoon: partOfDayEndHour.morning,
  evening: partOfDayEndHour.afternoon,
};

const make = Effect.gen(function* () {
  const calendar = yield* CalendarStore;
  const tasks = yield* TaskStore;
  const travel = yield* TravelService;
  const household = yield* HouseholdTimeZoneStore;
  const store = yield* ReminderStore;
  const digest = yield* Digest.Digest;
  const encoder = new TextEncoder();

  const item = Effect.fnUntraced(function* (
    kind: Item["kind"],
    title: string,
    dueAt: string,
    expiresAt: Item["expiresAt"],
    identity: ReadonlyArray<unknown>,
    chore: Item["chore"] = null,
  ) {
    const reminderId = yield* digest.digestHex(
      Digest.sha256,
      encoder.encode(JSON.stringify([kind, ...identity])),
    );

    return { reminderId, version: null, kind, title, dueAt, expiresAt, chore };
  });

  const readEvents = Effect.fnUntraced(function* (
    now: Temporal.Instant,
    timeZone: string,
    minutes: number,
  ) {
    const occurrences = yield* calendar.occurrences({
      from: now.toString(),
      to: now.add({ minutes, milliseconds: 1 }).toString(),
      timeZone,
    });

    const items: Item[] = [];

    for (const occurrence of occurrences) {
      if (!("startInstant" in occurrence) || occurrence.event.status === "cancelled") continue;

      const start = Temporal.Instant.from(occurrence.startInstant);

      if (!before(now, start)) continue;

      const due = start.subtract({ minutes });
      const { event, id } = occurrence;

      items.push(
        yield* item("event", event.title, due.toString(), start.toString(), [
          event.calendarId,
          id,
          start.toString(),
        ]),
      );
    }

    return items;
  });

  const readDepartures = Effect.fnUntraced(function* (now: Temporal.Instant, timeZone: string) {
    const departures = yield* travel.departures(
      {
        from: now.subtract({ minutes: maxTravelMinutes }).toString(),
        to: now.add({ milliseconds: 1 }).toString(),
        timeZone,
      },
      undefined,
    );

    const items: Item[] = [];

    for (const { occurrence, departureInstant, travelVersion } of departures) {
      if (!("startInstant" in occurrence) || occurrence.event.status === "cancelled") continue;

      const start = Temporal.Instant.from(occurrence.startInstant);

      if (!before(now, start)) continue;

      const { event, id } = occurrence;

      items.push(
        yield* item("departure", event.title, departureInstant, start.toString(), [
          event.calendarId,
          id,
          start.toString(),
          travelVersion,
        ]),
      );
    }

    return items;
  });

  const readChores = Effect.fnUntraced(function* (now: Temporal.Instant, timeZone: string) {
    const today = now.toZonedDateTimeISO(timeZone).toPlainDate();

    const occurrences = yield* tasks.reminderOccurrences({
      from: today.toZonedDateTime(timeZone).toInstant().toString(),
      to: today.add({ days: 1 }).toZonedDateTime(timeZone).toInstant().toString(),
      timeZone,
    });

    const items: Item[] = [];

    for (const { incarnation, occurrence } of occurrences) {
      if (!occurrence.slots.some(({ status }) => status === "pending" || status === "late"))
        continue;

      const { id, due, dueInstant, partOfDay, title } = occurrence;
      const day = Temporal.PlainDate.from(occurrence.day);

      const scheduled =
        dueInstant === null || due?._tag === "Date" ? null : Temporal.Instant.from(dueInstant);

      const hour = partOfDay === null ? 9 : choreHour[partOfDay];
      const localDue = day.toZonedDateTime({ timeZone, plainTime: { hour } }).toInstant();

      const dueAt =
        scheduled !== null && (partOfDay === null || before(localDue, scheduled))
          ? scheduled
          : localDue;

      if (before(now, dueAt)) continue;

      items.push(
        yield* item(
          "chore",
          title,
          dueAt.toString(),
          null,
          [
            incarnation,
            id,
            due,
            dueInstant,
            partOfDay === null || due === null ? null : dueAt.toString(),
          ],
          {
            day: due === null ? null : occurrence.day,
            partOfDay,
            dueAt: scheduled?.toString() ?? null,
          },
        ),
      );
    }

    return items;
  });

  const read = Effect.fnUntraced(
    function* (id: string, displayTimeZone: string, now: Temporal.Instant) {
      const settings = yield* store.getSettings(id);
      const householdZone = yield* household.get;
      const timeZone = householdZone.timeZone ?? displayTimeZone;

      const quiet = isQuiet(
        settings.quietHours,
        now.toZonedDateTimeISO(displayTimeZone).toPlainTime(),
      );

      if (!settings.enabled || quiet) return { inbox: { items: [], timeZone, quiet }, settings };

      const { eventLeadMinutes, departures, chores } = settings;

      const events =
        eventLeadMinutes === null ? [] : yield* readEvents(now, timeZone, eventLeadMinutes);

      const leave = departures ? yield* readDepartures(now, timeZone) : [];
      const due = chores ? yield* readChores(now, timeZone) : [];

      const candidates = new Map(
        [...leave, ...events, ...due].map((entry) => [entry.reminderId, entry]),
      );

      const states = candidates.size === 0 ? [] : yield* store.states(id, [...candidates.keys()]);
      const byId = new Map(states.map((row) => [row.reminder_id, row]));
      const items: Item[] = [];

      for (const [key, entry] of candidates) {
        const state = byId.get(key);

        if (
          state?.action === "dismiss" ||
          (state?.snoozed_until != null && before(now, Temporal.Instant.from(state.snoozed_until)))
        )
          continue;

        items.push({ ...entry, version: state?.operation_id ?? null });
      }

      items.sort((a, b) => compare(a.dueAt, b.dueAt) || a.reminderId.localeCompare(b.reminderId));

      return { inbox: { items, timeZone, quiet }, settings };
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const list = Effect.fnUntraced(function* (id: string, displayTimeZone: string) {
    const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);
    const { inbox } = yield* read(id, displayTimeZone, now);

    return inbox satisfies typeof ReminderInbox.Type;
  });

  const act = Effect.fnUntraced(function* (
    id: string,
    reminderId: string,
    displayTimeZone: string,
    request: typeof ReminderActionWrite.Type,
  ) {
    const replay = yield* store.findReplay(id, reminderId, displayTimeZone, request);

    if (replay !== undefined) return replay;

    const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);
    const { inbox, settings } = yield* read(id, displayTimeZone, now);

    if (
      !inbox.items.some(
        (entry) => entry.reminderId === reminderId && entry.version === request.version,
      )
    ) {
      const replay = yield* store.findReplay(id, reminderId, displayTimeZone, request);

      return replay ?? (yield* new Conflict({ id: reminderId }));
    }

    return yield* store.setAction(id, reminderId, displayTimeZone, settings.version, request, now);
  });

  return { list, act };
});

export class ReminderService extends Context.Service<
  ReminderService,
  Effect.Success<typeof make>
>()("@fridgedoor/server/ReminderService") {
  static readonly layer = Layer.effect(this, make).pipe(Layer.provide(Digest.layerWebCrypto));
}
