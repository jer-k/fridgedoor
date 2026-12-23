import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { PopoverCases } from "./popover.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const dialog = (name: string) => HtmlLocator.role("dialog", { name });

const status = HtmlLocator.role("status");

describe("Popover with the real kit", () => {
  it.effect("opens from its trigger, takes its name from the title and closes again", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(PopoverCases.people);
      const trigger = button("Who’s shown");

      yield* play.click(trigger);
      yield* play.expect(dialog("Who’s shown")).toExist();
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true");
      yield* play.click(HtmlLocator.role("checkbox", { name: "Kit" }));
      yield* play.expect(dialog("Who’s shown")).toExist();
      yield* play.click(trigger);
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
      yield* play.expect(status).toHaveText("Sent: opened, closed");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
