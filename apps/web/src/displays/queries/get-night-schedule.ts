import { NightSchedule } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayClient, DisplayReadFailed } from "../services/display-preferences.ts";
import { retryDisplayRead } from "#api/queries/retry-failed-read";

export class GetNightSchedule extends Query.Service<GetNightSchedule>()(
  "display/GetNightSchedule",
  {
    success: NightSchedule,
    error: DisplayReadFailed,
    staleTime: "0 seconds",
    refetchInterval: retryDisplayRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(DisplayClient, (client) => () => client.getNightSchedule),
  );
}
