import { Announcement } from "@fridgedoor/domain/announcements";
import { Effect, Schedule, Schema } from "effect";
import { Query } from "effect/ui";
import { AnnouncementsApi } from "../services/api.ts";
import { retryFailedRead } from "./retry-failed-read.ts";

export class ListAnnouncements extends Query.Service<ListAnnouncements>()(
  "announcements/ListAnnouncements",
  {
    success: Schema.Array(Announcement),
    error: Schema.Literal("unavailable"),
    staleTime: 0,
    refetchInterval: retryFailedRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      AnnouncementsApi,
      ({ announcements }) =>
        () =>
          announcements.list().pipe(
            Effect.retry({ times: 1, schedule: Schedule.spaced("500 millis") }),
            Effect.timeout("6 seconds"),
            Effect.mapError(() => "unavailable" as const),
          ),
    ),
  );
}
