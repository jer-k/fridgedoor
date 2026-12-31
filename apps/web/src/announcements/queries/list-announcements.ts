import { Announcement } from "@fridgedoor/domain/announcements";
import { Effect, Schedule, Schema } from "effect";
import { Query } from "effect/ui";
import { AnnouncementsApi } from "#api/services/api";
import { readFailureKind, retryFailedRead } from "#api/queries/retry-failed-read";

export class ListAnnouncements extends Query.Service<ListAnnouncements>()(
  "announcements/ListAnnouncements",
  {
    success: Schema.Array(Announcement),
    error: Schema.Union([
      Schema.Literal("unavailable"),
      Schema.Struct({ unreachable: Schema.Literal(true) }),
    ]),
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
            Effect.timeout("4 seconds"),
            Effect.mapError((error) =>
              readFailureKind(error).unreachable === true
                ? { unreachable: true as const }
                : ("unavailable" as const),
            ),
          ),
    ),
  );
}
