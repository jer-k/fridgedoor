import { DisplayAppearance, DisplayId } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayAppearanceClient } from "../services/display-appearance.ts";
import { DisplayReadFailed } from "../services/display-preferences.ts";
import { retryDisplayRead } from "#api/queries/retry-failed-read";

export class GetDisplayAppearance extends Query.Service<GetDisplayAppearance>()(
  "display/GetDisplayAppearance",
  {
    args: { id: DisplayId },
    success: DisplayAppearance,
    error: DisplayReadFailed,
    staleTime: "0 seconds",
    refetchInterval: retryDisplayRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayAppearanceClient,
      (client) =>
        ({ id }) =>
          client.get(id),
    ),
  );
}
