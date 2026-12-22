import { DisplayAppearance, DisplayId } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayAppearanceClient } from "../display/display-appearance.ts";
import { DisplayReadFailed } from "../display/display-preferences.ts";
import { retryDisplayRead } from "./retry-failed-read.ts";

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
