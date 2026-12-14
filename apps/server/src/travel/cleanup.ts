import { Effect } from "effect";
import type { SqlClient, SqlError } from "effect/sql";
import { eventTravelTable } from "../migrations/index.ts";

/**
 * Deletes travel settings for a deleted event, or for every event of a deleted calendar when
 * `uid` is omitted. `CalendarStore` runs it inside the deletion's transaction.
 */
export const deleteEventTravel =
  (namespace: string) =>
  (
    sql: SqlClient.SqlClient,
    calendarId: string,
    uid?: string,
  ): Effect.Effect<void, SqlError.SqlError> => {
    const series = uid === undefined ? sql`` : sql`AND uid = ${uid}`;

    return sql`DELETE FROM ${sql(eventTravelTable)}
      WHERE namespace = ${namespace} AND calendar_id = ${calendarId} ${series}`.pipe(Effect.asVoid);
  };
