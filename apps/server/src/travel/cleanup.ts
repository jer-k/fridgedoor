import { Effect } from "effect";
import type { SqlClient, SqlError } from "effect/sql";
import { eventReminderExceptionsTable, eventTravelTable } from "../migrations/index.ts";

/**
 * Deletes household settings for a deleted event, or for every event of a deleted calendar when
 * `uid` is omitted. `CalendarStore` runs it inside the deletion's transaction.
 */
export const deleteEventSettings =
  (namespace: string) =>
  (
    sql: SqlClient.SqlClient,
    calendarId: string,
    uid?: string,
  ): Effect.Effect<void, SqlError.SqlError> => {
    const series = uid === undefined ? sql`` : sql`AND uid = ${uid}`;

    const where = sql`WHERE namespace = ${namespace} AND calendar_id = ${calendarId} ${series}`;

    return sql`DELETE FROM ${sql(eventTravelTable)} ${where}`.pipe(
      Effect.andThen(sql`DELETE FROM ${sql(eventReminderExceptionsTable)} ${where}`),
      Effect.asVoid,
    );
  };
