import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ButtonCases, ButtonDisabledCases } from "./button.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

describe("Button with a real Dialog", () => {
  it.effect("keeps the trigger's state through open and close", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonCases.dialog);
      const trigger = button("Open settings");

      yield* play.expect(trigger).toHaveAttributes({
        "aria-haspopup": "dialog",
        "aria-expanded": "false",
        "data-popup-open": false,
      });
      yield* play.click(trigger);
      yield* play
        .expect(trigger)
        .toHaveAttributes({ "aria-expanded": "true", "data-popup-open": "" });
      yield* play.expect(trigger).toHaveAttribute("class", /rounded-control/);
      yield* play.click(button("Close"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});

describe("Disabled Button parts", () => {
  it.effect("stay focusable and open nothing", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonDisabledCases.parts);

      for (const name of ["Dialog", "Sheet", "Menu", "Popover", "Elsewhere"]) {
        yield* play.expect(button(name)).toHaveAttributes({
          "aria-disabled": "true",
          disabled: false,
          type: "button",
        });
        yield* play.click(button(name));
        yield* play.expectIgnored();
      }

      yield* play.expect(HtmlLocator.role("status")).toHaveText("Log:");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("still say that they open a dialog drawn elsewhere", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonDisabledCases.parts);

      yield* play.expect(button("Elsewhere")).toHaveAttributes({
        "aria-haspopup": "dialog",
        "aria-expanded": "false",
      });
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("close nothing from inside an open dialog", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ButtonDisabledCases.parts);

      yield* play.click(button("Closers"));
      yield* play.click(button("Cancel"));
      yield* play.expectIgnored();
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Log: open closers");
      yield* play.click(button("Leave"));
      yield* play.expect(HtmlLocator.role("status")).toHaveText("Log: open closers, close");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
