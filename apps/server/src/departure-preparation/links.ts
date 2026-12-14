import type { SqlClient } from "effect/sql";
import {
  departurePreparationLinksTable,
  departurePreparationTable,
  eventTravelTable,
  membersTable,
} from "../migrations/index.ts";

/** Shared validity checks. Readers join the current task revision. A reorder matches the revision it just replaced under lock. */
export const preparationLinks = (sql: SqlClient.SqlClient, eventsTable: string) => sql`
  FROM ${sql(departurePreparationTable)} p
  JOIN ${sql(eventsTable)} e ON e.calendar_id = p.calendar_id AND e.uid = p.uid AND e.version = p.event_version
  JOIN ${sql(eventTravelTable)} t ON t.namespace = p.namespace AND t.calendar_id = p.calendar_id AND t.uid = p.uid
    AND t.version = p.travel_version AND t.travel_minutes IS NOT NULL
  JOIN ${sql(departurePreparationLinksTable)} l ON l.namespace = p.namespace AND l.calendar_id = p.calendar_id AND l.uid = p.uid
  JOIN ${sql(membersTable)} m ON m.id = l.member_id AND m.version = l.member_version
`;
