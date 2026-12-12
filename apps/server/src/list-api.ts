import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { ListStore } from "./lists/store.ts";

export const ListsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "lists",
  Effect.fn(function* (handlers) {
    const store = yield* ListStore;

    return handlers
      .handle("list", store.list)
      .handle("get", ({ params }) => store.get(params.listId))
      .handle("create", ({ payload: { id, name } }) => store.create(id, name))
      .handle("update", ({ params, payload: { name, version } }) =>
        store.update(params.listId, name, version),
      )
      .handle("remove", ({ params, query }) => store.remove(params.listId, query.version))
      .handle("addItem", ({ params, payload }) => store.addItem(params.listId, payload))
      .handle("addItems", ({ params, payload }) => store.addItems(params.listId, payload))
      .handle("updateItem", ({ params, payload: { text, checked, version } }) =>
        store.updateItem(params.listId, params.itemId, text, checked, version),
      )
      .handle("removeItem", ({ params, query }) =>
        store.removeItem(params.listId, params.itemId, query.version),
      );
  }),
);
