import { DisplayId, DisplayScreensaver } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayReadFailed } from "../services/display-preferences.ts";
import { DisplayScreensaverClient } from "../services/display-screensaver.ts";
import { retryDisplayRead } from "#api/queries/retry-failed-read";

export class GetDisplayScreensaver extends Query.Service<GetDisplayScreensaver>()(
  "display/GetDisplayScreensaver",
  {
    args: { id: DisplayId },
    success: DisplayScreensaver,
    error: DisplayReadFailed,
    staleTime: "0 seconds",
    refetchInterval: retryDisplayRead,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayScreensaverClient,
      ({ get }) =>
        ({ id }) =>
          get(id),
    ),
  );
}
