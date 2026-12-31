import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { CheckRowCases } from "./check-row.cases.ts";

const box = (name: string) => HtmlLocator.role("checkbox", { name });

const status = HtmlLocator.role("status");

describe("CheckRow", () => {
  it.effect("disables loading rows and sends toggles from available rows", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckRowCases.chores);

      yield* play.expect(box("Set the table, Ada, Max")).toBeDisabled();
      yield* play.expect(box("Walk the dog, Ada · Shared")).toBeDisabled();
      yield* play.expect(status).toHaveText("Sent:");
      yield* play.click(box("Pack swim bag, Max · Morning"));
      yield* play.expect(status).toHaveText("Sent: bag-max true");
      yield* play.expect(box("Pack swim bag, Max · Morning")).toBeChecked();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends only the button's message from a button beside the row", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CheckRowCases.aisle);

      yield* play.click(HtmlLocator.role("button", { name: "Move Milk" }));
      yield* play.expect(status).toHaveText("Sent: move milk");
      yield* play.expect(box("Milk")).toBeChecked(false);
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
