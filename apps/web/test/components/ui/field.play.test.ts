import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { FieldCases } from "./field.cases.ts";

const role = HtmlLocator.role;

describe("Field with a real Select", () => {
  it.effect("names the trigger and its popup, and describes the trigger", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(FieldCases.select);
      const trigger = role("combobox", { name: "Repeat" });

      yield* play.click(trigger);
      yield* play.expect(role("listbox", { name: "Repeat" })).toExist();
      yield* play.click(role("option", { name: "Never" }));
      yield* play.expect(trigger).toHaveText("Never");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
