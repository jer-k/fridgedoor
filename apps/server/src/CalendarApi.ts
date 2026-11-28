import type { EditError } from "@fridgedoor/calendar";
import type { IcsError } from "@fridgedoor/calendar/ics";
import type { NotFound as StoreNotFound, StaleWrite } from "@fridgedoor/calendar/sql";
import { CalendarStore } from "@fridgedoor/calendar/sql";
import { FridgedoorApi } from "@fridgedoor/domain/Api";
import { Conflict, InvalidCalendarRequest, NotFound } from "@fridgedoor/domain/Calendar";
import { Effect, type Schema } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { SqlClient, type SqlError } from "effect/sql";
import { Household } from "./Household.ts";

type StoreError =
  | EditError
  | IcsError
  | StoreNotFound
  | StaleWrite
  | SqlError.SqlError
  | Schema.SchemaError;

const mapStoreErrors = <A, R>(effect: Effect.Effect<A, StoreError, R>) =>
  Effect.catchTags(effect, {
    SqlError: Effect.die,
    SchemaError: ({ message }) => new InvalidCalendarRequest({ message }),
    StaleWrite: ({ id }) => new Conflict({ id }),
    NotFound: ({ id }) => new NotFound({ id }),
    RecurrenceError: ({ message }) => new InvalidCalendarRequest({ message }),
    InvalidRecurrenceId: () => new InvalidCalendarRequest({ message: "Unknown recurrence ID" }),
    OccurrenceLimitExceeded: ({ limit }) =>
      new InvalidCalendarRequest({ message: `Occurrence limit exceeded (${limit})` }),
    IcsError: ({ message }) => new InvalidCalendarRequest({ message }),
  });

const requireSameId = (actual: string, expected: string) =>
  actual === expected
    ? Effect.void
    : new InvalidCalendarRequest({ message: "Payload identity must match the path" });

export const MembersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "members",
  Effect.fn(function* (handlers) {
    const household = yield* Household;

    return handlers
      .handle("list", () => household.listMembers())
      .handle("get", ({ params }) => household.getMember(params.memberId))
      .handle("create", ({ payload }) => household.createMember(payload.id, payload))
      .handle("update", ({ params, payload }) =>
        household.updateMember(params.memberId, payload, payload.version),
      )
      .handle("remove", ({ params, query }) =>
        household.deleteMember(params.memberId, query.version),
      );
  }),
);

export const CalendarsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "calendars",
  Effect.fn(function* (handlers) {
    const store = yield* CalendarStore;
    const household = yield* Household;
    const sql = yield* SqlClient.SqlClient;

    return handlers
      .handle("list", () =>
        Effect.gen(function* () {
          const calendars = yield* store.listCalendars().pipe(Effect.orDie);
          const owners = yield* household.listOwners();

          return calendars.map((calendar) => {
            const owner = owners.get(calendar.value.id);

            return {
              ...calendar,
              source: owner?.source ?? "local",
              ownerId: owner?.member_id ?? null,
            };
          });
        }),
      )
      .handle("get", ({ params: { calendarId } }) =>
        Effect.gen(function* () {
          const calendar = yield* store.getCalendar(calendarId).pipe(mapStoreErrors);
          const owner = yield* household.ownerFor(calendarId);

          return {
            ...calendar,
            source: owner?.source ?? "local",
            ownerId: owner?.member_id ?? null,
          };
        }),
      )
      .handle("create", ({ payload: { value, source, ownerId } }) =>
        sql
          .withTransaction(
            Effect.gen(function* () {
              const calendar = yield* store.createCalendar(value).pipe(mapStoreErrors);
              yield* household.setOwner(value.id, ownerId, source);

              return { ...calendar, source, ownerId };
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("update", ({ params, payload: { value, source, ownerId, version } }) =>
        sql
          .withTransaction(
            Effect.gen(function* () {
              yield* requireSameId(value.id, params.calendarId);
              const calendar = yield* store.updateCalendar(value, version).pipe(mapStoreErrors);
              yield* household.setOwner(value.id, ownerId, source);

              return { ...calendar, source, ownerId };
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("remove", ({ params: { calendarId }, query: { version } }) =>
        sql
          .withTransaction(
            Effect.gen(function* () {
              yield* store.deleteCalendar(calendarId, version).pipe(mapStoreErrors);
              yield* household.removeOwner(calendarId);
            }),
          )
          .pipe(Effect.catchTag("SqlError", Effect.die)),
      )
      .handle("importIcs", ({ params, payload, query }) =>
        store.importIcs(params.calendarId, query.version, payload).pipe(mapStoreErrors),
      )
      .handle("exportIcs", ({ params }) => store.exportIcs(params.calendarId).pipe(mapStoreErrors));
  }),
);

export const EventsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "events",
  Effect.fn(function* (handlers) {
    const store = yield* CalendarStore;
    const household = yield* Household;

    return handlers
      .handle("list", ({ params }) => store.listEvents(params.calendarId).pipe(mapStoreErrors))
      .handle("get", ({ params }) =>
        store.getEvent(params.calendarId, params.uid).pipe(mapStoreErrors),
      )
      .handle("create", ({ params, payload }) =>
        Effect.gen(function* () {
          yield* requireSameId(payload.event.calendarId, params.calendarId);

          return yield* store.createEvent(payload).pipe(mapStoreErrors);
        }),
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          yield* requireSameId(payload.value.event.calendarId, params.calendarId);
          yield* requireSameId(payload.value.event.uid, params.uid);

          return yield* store.updateEvent(payload.value, payload.version).pipe(mapStoreErrors);
        }),
      )
      .handle("remove", ({ params, query }) =>
        store.deleteEvent(params.calendarId, params.uid, query.version).pipe(mapStoreErrors),
      )
      .handle("edit", ({ params, payload }) => {
        const { edit, timeZone, version } = payload;

        const command =
          edit.scope === "this"
            ? edit.patch === null
              ? { scope: "cancel" as const, recurrenceId: edit.recurrenceId }
              : { ...edit, patch: edit.patch }
            : edit;

        return store
          .editSeries(params.calendarId, params.uid, version, timeZone, command)
          .pipe(mapStoreErrors);
      })
      .handle("occurrences", ({ query }) =>
        Effect.gen(function* () {
          const { calendars, members, from, to, timeZone } = query;
          let calendarIds = calendars;

          if (members !== undefined) {
            const owned = yield* household.calendarsFor(members);
            calendarIds =
              calendars === undefined ? owned : calendars.filter((id) => owned.includes(id));
          }

          return yield* store.occurrences({ from, to, timeZone }, calendarIds).pipe(mapStoreErrors);
        }),
      )
      .handle("changes", () => Effect.succeed(store.changes));
  }),
);
