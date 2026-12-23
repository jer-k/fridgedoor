import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ListRowCases } from "./list-row.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const status = HtmlLocator.role("status");

describe("ListRow with a real Checkbox", () => {
  it.effect("sends only the message of the control that was pressed", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(ListRowCases.pressable);

      yield* play.click(button("Set the table"));
      yield* play.expect(status).toHaveText("Sent: open table");
      yield* play.click(HtmlLocator.role("checkbox", { name: "Done: Set the table" }));
      yield* play.expect(status).toHaveText("Sent: open table, toggle table");
      yield* play.click(button("Move Set the table"));
      yield* play.expect(status).toHaveText("Sent: open table, toggle table, move table");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
