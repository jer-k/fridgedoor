import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { SharedListPanelNoDeps } from "../../src/lists/shared-list-panel.ts";

it.effect("reports an unconfirmed add as an alert without marking the typed items as invalid", () =>
  Effect.gen(function* () {
    const listId = "groceries";
    const list = { id: listId, name: "Groceries", version: "1", items: [] };
    const reason = "These items may already be on the list.";

    const scene = yield* HtmlScene.make(SharedListPanelNoDeps, {
      listId,
      availableIds: [listId],
      implicitSelection: false,
      creating: false,
    });

    scene.given(
      (model) => ({
        ...model,
        drafts: [
          {
            listId,
            rename: null,
            text: "Pears",
            adding: false,
            retry: { requestId: "add", items: [{ id: "add-0", text: "Pears" }] },
            addError: reason,
            itemError: null,
          },
        ],
      }),
      { list },
    );

    const items = HtmlLocator.role("textbox", { name: "Add items" });

    scene.expect(Locator.and(items, Locator.attr("aria-invalid", "true"))).toBeAbsent();
    scene.expect(HtmlLocator.role("alert")).toHaveText(reason);
    scene.expect(Locator.attr("id", "lists-add-error")).toHaveText(reason);
    scene
      .expect(HtmlLocator.role("button", { name: "Discard draft" }))
      .toHaveAttribute("aria-describedby", "lists-add-error");
  }),
);
