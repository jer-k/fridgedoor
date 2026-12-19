import type { SqlClient } from "effect/sql";
import { taskCompletionsTable, taskRecognitionTable } from "../migrations/index.ts";

/** Live personal completions eligible for star review or a reward credit. */
export const liveRecognition = (sql: SqlClient.SqlClient) => sql`
  FROM ${sql(taskRecognitionTable)} r JOIN ${sql(taskCompletionsTable)} c
    ON c.task_id = r.task_id AND c.occurrence_key = r.occurrence_key
    AND c.part_of_day = r.part_of_day AND c.slot = r.member_id
  WHERE c.status = 'done' AND c.completed_by = r.member_id
`;
