import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Menu, MenuEvents, RadioGroup, RadioGroupEvents } from "effect/ui/kit";
import { TrackMenuRoot } from "../../src/components/ui/menu.ts";
import { Locator } from "effect/ui/testing";
import {
  AisleEditor,
  ShoppingAislesMessage,
  ShoppingAislesNoDeps,
  WriteAisles,
} from "../../src/lists/shopping-aisles.ts";

const listId = "groceries";

const list = {
  id: listId,
  name: "Groceries",
  version: "1",
  aislesVersion: "catalog",
  aisles: [{ id: "produce", name: "Produce", version: "1", items: [] }],
  unassigned: [],
};

const props = { listId, availableIds: [listId, "errands"], visible: true, pendingItems: [] };

const shop = HtmlLocator.role("radio", { name: "By aisle" });

const byAisle = (scene: HtmlScene.Steps<typeof ShoppingAislesNoDeps>) =>
  scene.childEmit(RadioGroup, "item-order", RadioGroupEvents.Picked({ value: "aisles" }));

it.effect("displays saved aisles when the list has no items and explains deletion", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ShoppingAislesNoDeps, props);
    scene.expectMount(TrackMenuRoot());

    scene.expect(shop).toHaveAttribute("aria-checked", "false");
    scene.expect(HtmlLocator.role("heading", { name: "Produce" })).toBeAbsent();
    byAisle(scene);
    scene.loaded("grouped", list);

    scene.expect(shop).toHaveAttribute("aria-checked", "true");
    scene.expect(Locator.text("This list is empty. Your aisles are still saved.")).toExist();
    scene.expect(HtmlLocator.role("heading", { name: "Produce" })).toExist();
    scene.expect(HtmlLocator.role("heading", { name: "Unassigned" })).toExist();

    scene.childEmit(Menu, "list-actions", MenuEvents.Picked({ value: "manage:" + listId }));
    scene.click(HtmlLocator.role("button", { name: "Delete Produce" }));
    scene.resolve(HtmlCommand.Focus, { found: true });
    scene
      .expect(Locator.text("Items in this aisle will stay on the list under Unassigned"))
      .toExist();
    scene.expect(Locator.attr("data-prevent-idle", "")).toExist();

    scene.click(HtmlLocator.role("button", { name: "Cancel" }));
    scene.resolve(HtmlCommand.Focus, { found: true }).expectNone();
    scene.expect(Locator.attr("data-prevent-idle", "")).toBeAbsent();
    scene.expect(HtmlLocator.role("heading", { name: "Produce" })).toExist();
  }),
);

it.effect(
  "keeps a rename draft across lists and waits for explicit confirmation after a change",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ShoppingAislesNoDeps, props);
      scene.expectMount(TrackMenuRoot());
      const name = HtmlLocator.role("textbox", { name: "Aisle name" });
      const save = HtmlLocator.role("button", { name: "Save aisle name" });

      byAisle(scene);
      scene.loaded("grouped", list);
      scene.childEmit(Menu, "list-actions", MenuEvents.Picked({ value: "manage:" + listId }));
      scene.click(HtmlLocator.role("button", { name: "Rename Produce" }));
      scene.resolve(HtmlCommand.Focus, { found: true });
      scene.type(name, "Fruit");
      scene.props({ ...props, listId: "errands" });
      scene.expect(Locator.attr("data-prevent-idle", "")).toExist();
      scene.expect(name).toBeAbsent();
      scene.props(props).loaded("grouped", {
        ...list,
        aislesVersion: "new-catalog",
        aisles: [{ id: "produce", name: "Greens", version: "2", items: [] }],
      });
      scene.expect(name).toHaveValue("Fruit");
      scene.click(save).expectNone();
      scene.expect(Locator.text("Currently named “Greens”.")).toExist();
      scene
        .expect(HtmlLocator.role("alert"))
        .toHaveText("The aisle or item changed. Review its current details before trying again.");

      const write = AisleEditor.Rename({ id: "produce", version: "2", name: "Fruit" });
      const command = WriteAisles.make({ listId, write });

      scene.click(save).expectExact(command);
      scene.resolve(
        command,
        ShoppingAislesMessage.SettledAisleWrite({ listId, write, outcome: "saved" }),
      );
      scene.loaded("grouped", {
        ...list,
        aislesVersion: "saved-catalog",
        aisles: [{ id: "produce", name: "Fruit", version: "3", items: [] }],
      });
      scene.resolve(HtmlCommand.Focus, { found: true }).expectNone();
      scene.expect(HtmlLocator.role("heading", { name: "Fruit" })).toExist();
      scene.expect(Locator.attr("data-prevent-idle", "")).toBeAbsent();
    }),
);
