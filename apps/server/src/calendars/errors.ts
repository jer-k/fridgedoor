import type { CalDavError } from "@fridgedoor/calendar/caldav";
import type { EditError } from "@fridgedoor/calendar";
import type { GoogleCalendarError } from "@fridgedoor/calendar/google";
import type { IcsError } from "@fridgedoor/calendar/ics";
import type { NotFound as StoreNotFound, StaleWrite } from "@fridgedoor/calendar/sql";
import type { IcsFeedError } from "@fridgedoor/calendar/sync";
import {
  CalendarFeedUnavailable,
  type GoogleNotConfigured,
  type ReadOnlyCalendar,
  type GoogleWriteUnconfirmed,
  InvalidCalendarRequest,
  SubscriptionFeedError,
} from "@fridgedoor/domain/calendar";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, type Schema } from "effect";
import type { SqlError } from "effect/sql";

type StoreError =
  | EditError
  | IcsError
  | StoreNotFound
  | StaleWrite
  | SqlError.SqlError
  | Schema.SchemaError
  | InvalidCalendarRequest
  | NotFound;

type TaggedStoreError<Tag> = Extract<StoreError, { readonly _tag: Tag }>;

const storeErrorHandlers = {
  SqlError: Effect.die,
  SchemaError: ({ message }: TaggedStoreError<"SchemaError">) =>
    new InvalidCalendarRequest({ message }),
  StaleWrite: ({ id }: TaggedStoreError<"StaleWrite">) => new Conflict({ id }),
  NotFound: ({ id }: TaggedStoreError<"NotFound">) => new NotFound({ id }),
  RecurrenceError: ({ message }: TaggedStoreError<"RecurrenceError">) =>
    new InvalidCalendarRequest({ message }),
  InvalidRecurrenceId: () => new InvalidCalendarRequest({ message: "Unknown recurrence ID" }),
  OccurrenceLimitExceeded: ({ limit }: TaggedStoreError<"OccurrenceLimitExceeded">) =>
    new InvalidCalendarRequest({ message: `Occurrence limit exceeded (${limit})` }),
  IcsError: ({ message }: IcsError) => new InvalidCalendarRequest({ message }),
};

export const mapStoreErrors = <A, R>(effect: Effect.Effect<A, StoreError, R>) =>
  Effect.catchTags(effect, storeErrorHandlers);

export const mapSubscriptionErrors = <A, R>(
  effect: Effect.Effect<A, StoreError | IcsFeedError, R>,
) =>
  Effect.catchTags(effect, {
    ...storeErrorHandlers,
    IcsFeedError: ({ kind, message }) =>
      kind === "storage" ? new CalendarFeedUnavailable() : new SubscriptionFeedError({ message }),
  });

type GoogleError = StoreError | GoogleCalendarError | GoogleNotConfigured;

export const mapGoogleCalendarErrors = <A, R>(effect: Effect.Effect<A, GoogleError, R>) =>
  Effect.catchTags(effect, googleErrors);

export const mapGoogleWriteErrors = <A, R>(
  effect: Effect.Effect<A, GoogleError | ReadOnlyCalendar | GoogleWriteUnconfirmed, R>,
) => Effect.catchTags(effect, googleErrors);

const googleErrors = {
  ...storeErrorHandlers,
  GoogleCalendarError: ({ kind, message }: GoogleCalendarError) =>
    kind === "storage" ? new CalendarFeedUnavailable() : new SubscriptionFeedError({ message }),
};

export const mapCalDavCalendarErrors = <A, R>(
  effect: Effect.Effect<A, StoreError | CalDavError, R>,
) =>
  Effect.catchTags(effect, {
    ...storeErrorHandlers,
    CalDavError: ({ kind, message }) =>
      kind === "storage" ? new CalendarFeedUnavailable() : new SubscriptionFeedError({ message }),
  });

export const requireSameId = (actual: string, expected: string) =>
  actual === expected
    ? Effect.void
    : new InvalidCalendarRequest({ message: "Payload identity must match the path" });
