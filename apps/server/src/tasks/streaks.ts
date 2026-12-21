import { DatabaseUnavailable, NotFound } from "@fridgedoor/domain/shared";
import type { TaskStreak, TaskStreaks, TaskStreaksQuery } from "@fridgedoor/domain/tasks";
import { Clock, Effect } from "effect";
import type { SqlClient } from "effect/sql";
import { membersTable } from "../migrations/index.ts";
import { liveRecognition } from "./recognition.ts";

interface StreakDay {
  readonly member_id: string;
  readonly local_day: string | null;
}

function summarize(rows: ReadonlyArray<StreakDay>, date: Temporal.PlainDate) {
  const today = date.toString();
  const yesterday = date.subtract({ days: 1 }).toString();
  const streaks = new Map<string, TaskStreak>();
  let run = 0;
  let nextDay: string | undefined;

  for (const { member_id: memberId, local_day: day } of rows) {
    const previous = streaks.get(memberId);

    if (previous === undefined) {
      run = 0;
      nextDay = undefined;
    }

    if (day !== null) {
      run = day === nextDay ? run + 1 : 1;
      nextDay = Temporal.PlainDate.from(day).add({ days: 1 }).toString();
    }

    streaks.set(memberId, {
      memberId,
      current: day === today || day === yesterday ? run : (previous?.current ?? 0),
      best: Math.max(run, previous?.best ?? 0),
      todayQualified: day === today || (previous?.todayQualified ?? false),
    });
  }

  return { today, streaks: [...streaks.values()] } satisfies TaskStreaks;
}

/** Read one snapshot of current members and their distinct recorded completion dates. */
export const readTaskStreaks = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  { memberId, timeZone }: TaskStreaksQuery,
) {
  const days = yield* sql<StreakDay>`
    WITH days AS (
      SELECT DISTINCT r.member_id, c.local_day
      ${liveRecognition(sql)}
      ${memberId === undefined ? sql`` : sql`AND r.member_id = ${memberId}`}
    )
    SELECT m.id AS member_id, days.local_day
    FROM ${sql(membersTable)} m LEFT JOIN days ON days.member_id = m.id
    ${memberId === undefined ? sql`` : sql`WHERE m.id = ${memberId}`}
    ORDER BY m.id, days.local_day
  `.pipe(Effect.mapError(() => new DatabaseUnavailable()));

  if (days.length === 0 && memberId !== undefined) return yield* new NotFound({ id: memberId });

  const now = Temporal.Instant.fromEpochMilliseconds(yield* Clock.currentTimeMillis);

  return summarize(days, now.toZonedDateTimeISO(timeZone).toPlainDate());
});
