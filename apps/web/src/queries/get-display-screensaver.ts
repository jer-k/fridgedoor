import { DisplayId, DisplayScreensaver } from "@fridgedoor/domain/displays";
import { Effect } from "effect";
import { Query } from "effect/ui";
import { DisplayReadFailed } from "../display/display-preferences.ts";
import { DisplayScreensaverClient } from "../display/display-screensaver.ts";
import { retryDisplayRead } from "./retry-failed-read.ts";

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
