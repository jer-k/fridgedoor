import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import {
  SharedListPanelMessage as Message,
  SharedListPanelNoDeps,
  ToggleItem,
} from "../../src/lists/shared-list-panel.ts";

it.effect("keeps a pending check per item and permits undo with the refreshed version", () =>
  Effect.gen(function* () {
    const listId = "groceries";
    const pears = { id: "pears", text: "Pears", version: "1", checked: false };
    const oats = { ...pears, id: "oats", text: "Oats" };
    const list = { id: listId, name: "Groceries", version: "1", items: [pears, oats] };

    const story = yield* Story.make(SharedListPanelNoDeps, {
      listId,
      availableIds: [listId],
      implicitSelection: false,
      creating: false,
    });

    story
      .loaded("list", list)
      .send(Message.ClickedItem({ listId, item: pears }))
      .expectExact(ToggleItem.make({ listId, item: pears }))
      .keepPending(ToggleItem.make({ listId, item: pears }))
      .send(Message.ClickedItem({ listId, item: pears }))
      .expectExact(ToggleItem.make({ listId, item: pears }))
      .send(Message.ClickedItem({ listId, item: oats }))
      .expectExact(
        ToggleItem.make({ listId, item: pears }),
        ToggleItem.make({ listId, item: oats }),
      )
      .keepPending(ToggleItem.make({ listId, item: oats }));

    const checked = { ...pears, checked: true, version: "2" };

    story
      .resolve(
        ToggleItem.make({ listId, item: pears }),
        Message.SettledItem({ listId, itemId: pears.id, error: null }),
      )
      .loaded("list", { ...list, items: [oats, checked] })
      .send(Message.ClickedItem({ listId, item: checked }))
      .expectExact(
        ToggleItem.make({ listId, item: oats }),
        ToggleItem.make({ listId, item: checked }),
      );

    story
      .resolve(
        ToggleItem.make({ listId, item: oats }),
        Message.SettledItem({ listId, itemId: oats.id, error: null }),
      )
      .resolve(
        ToggleItem.make({ listId, item: checked }),
        Message.SettledItem({ listId, itemId: pears.id, error: null }),
      )
      .loaded("list", {
        ...list,
        items: [
          { ...pears, version: "3" },
          { ...oats, checked: true, version: "2" },
        ],
      });
    expect(story.model.pending).toEqual([]);
  }),
);
