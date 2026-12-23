import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { SwitchCases } from "./switch.cases.ts";

const control = HtmlLocator.role("switch", { name: "Remind me" });

const status = HtmlLocator.role("status");

describe("Switch in a Field", () => {
  it.effect("sends one message for a press and a label press", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SwitchCases.off);

      yield* play.click(control);
      yield* play.expect(status).toHaveText("On. Presses: 1");
      yield* play.click(Locator.text("Remind me"));
      yield* play.expect(status).toHaveText("Off. Presses: 2");
      yield* play.expect(control).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("stays as it was when refused", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SwitchCases.refused);

      yield* play.click(control);
      yield* play.expect(status).toHaveText("Off. Presses: 1");
      yield* play.expect(control).toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
