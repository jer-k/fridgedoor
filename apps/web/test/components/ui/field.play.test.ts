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

describe("Field beside a real Switch and Checkbox", () => {
  for (const toggle of [
    { example: FieldCases.switch, target: "switch", name: "Remind me", after: "false" },
    { example: FieldCases.checkbox, target: "checkbox", name: "Pack school bag", after: "true" },
  ] as const) {
    it.effect(`toggles the ${toggle.target}`, () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.fromCase(toggle.example);
        const control = role(toggle.target, { name: toggle.name });

        yield* play.click(control);
        yield* play.expect(control).toHaveAttribute("aria-checked", toggle.after);
      }).pipe(Effect.provide(TestHost.layer())),
    );
  }
});

describe("Independent fields", () => {
  it.effect("edits one answer without changing the adjacent input", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(FieldCases.pair);

      yield* play.type(role("textbox", { name: "Dinner name" }), "Tacos");
      yield* play.expect(role("textbox", { name: "Dinner name" })).toHaveValue("Tacos");
      yield* play.expect(role("textbox", { name: "Dessert" })).toHaveValue("Pie");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("checks only the selected row", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(FieldCases.rows);
      const bag = role("checkbox", { name: "Pack school bag" });

      yield* play.click(bag);
      yield* play.expect(bag).toHaveAttribute("aria-checked", "true");
      yield* play
        .expect(role("checkbox", { name: "Set the table" }))
        .toHaveAttribute("aria-checked", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
