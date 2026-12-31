import { DisplayPreferences } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayClient, DisplayReadFailed } from "../services/display-preferences.ts";
import { retryDisplayRead } from "#api/queries/retry-failed-read";

export class GetDisplay extends Query.Service<GetDisplay>()("display/GetDisplay", {
  success: DisplayPreferences,
  error: DisplayReadFailed,
  staleTime: "0 seconds",
  refetchInterval: retryDisplayRead,
}) {
  static readonly layer = this.toLayer(Effect.map(DisplayClient, (client) => () => client.get));
}
