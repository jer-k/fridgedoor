import { TodayLayout } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayClient, DisplayReadFailed } from "../display/display-preferences.ts";
import { retryDisplayRead } from "./retry-failed-read.ts";

export class GetTodayLayout extends Query.Service<GetTodayLayout>()("display/GetTodayLayout", {
  success: TodayLayout,
  error: DisplayReadFailed,
  staleTime: 0,
  refetchInterval: retryDisplayRead,
  idleTimeToLive: "5 minutes",
}) {
  static readonly layer = this.toLayer(
    Effect.map(DisplayClient, (client) => () => client.getTodayLayout),
  );
}
