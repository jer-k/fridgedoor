import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { SheetCases } from "./sheet.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const dialog = (name: string) => HtmlLocator.role("dialog", { name });

const output = HtmlLocator.role("status");

describe("Sheet with the real kit", () => {
  it.effect("opens from its trigger, describes itself, and closes from its header", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SheetCases.details);
      const trigger = button("See piano lesson");

      yield* play.expect(dialog("Piano lesson")).toBeAbsent();
      yield* play.click(trigger);
      yield* play.expect(dialog("Piano lesson")).toHaveAttribute("aria-describedby", /.+/);
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Piano lesson" }))
        .toHaveAttributes({ tabindex: "-1", autofocus: "" });
      yield* play.click(button("Close"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
      yield* play.expect(output).toHaveText("Closed: 1, refused: 0");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("opens for a trigger drawn elsewhere", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(SheetCases.elsewhere);
      const trigger = button("See packing list");

      yield* play.click(trigger);
      yield* play.expect(dialog("Packing list")).toExist();
      yield* play.click(button("Close"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
