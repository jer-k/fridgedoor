/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { CheckRow } from "../../../src/components/ui/check-row.ts";
import { checkRowExamples, CheckRowExample } from "./check-row.cases.ts";

const box = (name: string) => HtmlLocator.role("checkbox", { name });

const closedApi = <M>(h: Html.H<M>, message: M) => {
  const base = { key: "a", title: "Milk", checked: false, onToggle: () => message };

  // @ts-expect-error: there is no class option.
  CheckRow(h, { ...base, class: "wide" });
  // @ts-expect-error: there is no style option.
  CheckRow(h, { ...base, style: {} });
  // @ts-expect-error: there are no free attributes.
  CheckRow(h, { ...base, attrs: {} });
  // @ts-expect-error: a finished node takes no classes.
  CheckRow(h, base).class("wide");
};

const example = (name: keyof typeof checkRowExamples) =>
  HtmlScene.make(CheckRowExample, checkRowExamples[name].props);

describe("CheckRow", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("names each chore as Chores on Today does, and describes its state", () =>
    Effect.gen(function* () {
      const scene = yield* example("chores");

      scene
        .expect(box("Set the table, Ada, Max"))
        .toHaveAttributes({
          "aria-checked": "false",
          "aria-busy": "true",
          "aria-description": "Saving…",
          type: "button",
          "data-completion-action": "table:false",
        })
        .expect(box("Set the table, Ada, Max"))
        .toBeDisabled()
        .expect(box("Pack swim bag, Ada · Morning"))
        .toBeChecked()
        .expect(box("Water the herbs"))
        .toHaveAttribute("aria-description", "Skipped")
        .expect(box("Water the herbs"))
        .toBeDisabled()
        .expect(box("Hang up the towels"))
        .toBeDisabled()
        .expect(box("Take out recycling"))
        .toHaveAttribute("aria-description", "Late")
        .expect(box("Take out recycling"))
        .toBeDisabled(false);
    }),
  );

  it.effect("uses a supplied loading state instead of the saving fallback", () =>
    Effect.gen(function* () {
      const scene = yield* example("updating");

      scene
        .expect(box("Set the table, Ada, Max"))
        .toHaveAttribute("aria-description", "Updating…")
        .expect(box("Set the table, Ada, Max"))
        .toHaveText(/Updating…/u);
    }),
  );
});
