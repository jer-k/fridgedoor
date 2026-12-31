import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ButtonIconOnlyCases } from "./button-icon-only.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const status = HtmlLocator.role("status");

describe("Icon-only Button in a real host", () => {
  it.effect("keeps focus when a press reaches the last week", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonIconOnlyCases.week);
      const next = button("Next week");

      yield* play.click(next);
      yield* play.expect(next).toHaveAttribute("aria-disabled", "true");
      yield* play.expect(next).toBeFocused();
      yield* play.expect(next).toHaveAttribute("class", /focus-visible:opacity-100/);
      yield* play.click(next);
      yield* play.expectIgnored();
      yield* play.expect(status).toHaveText("Presses: 1");
      yield* play.expect(next).toBeFocused();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("opens and closes a real Dialog as its trigger", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonIconOnlyCases.dialog);
      const trigger = button("List options");

      yield* play.expect(trigger).toHaveAttributes({
        "aria-haspopup": "dialog",
        "aria-expanded": "false",
      });
      yield* play.click(trigger);
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true");
      yield* play.expect(trigger).toHaveAttribute("data-icon-only", "");
      yield* play.click(button("Done"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
