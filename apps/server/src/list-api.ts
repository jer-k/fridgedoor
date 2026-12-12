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
      .handle("remove", ({ params, query }) =>
        store.remove(params.listId, query.version, query.aislesVersion),
      )
      .handle("addItem", ({ params, payload }) => store.addItem(params.listId, payload))
      .handle("addItems", ({ params, payload }) => store.addItems(params.listId, payload))
      .handle("updateItem", ({ params, payload: { text, checked, version } }) =>
        store.updateItem(params.listId, params.itemId, text, checked, version),
      )
      .handle("removeItem", ({ params, query }) =>
        store.removeItem(params.listId, params.itemId, query.version),
      )
      .handle("getGrouped", ({ params }) => store.getGrouped(params.listId))
      .handle("createAisle", ({ params, payload }) =>
        store.createAisle(params.listId, payload.id, payload.name),
      )
      .handle("updateAisle", ({ params, payload }) =>
        store.updateAisle(params.listId, params.aisleId, payload.name, payload.version),
      )
      .handle("removeAisle", ({ params, query }) =>
        store.removeAisle(params.listId, params.aisleId, query.version),
      )
      .handle("reorderAisles", ({ params, payload }) =>
        store.reorderAisles(params.listId, payload.aisleIds, payload.version),
      )
      .handle("assignItemAisle", ({ params, payload }) =>
        store.assignItemAisle(params.listId, params.itemId, payload),
      );
  }),
);

export const ListTemplatesHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "listTemplates",
  Effect.fn(function* (handlers) {
    const store = yield* ListStore;

    return handlers
      .handle("list", store.listTemplates)
      .handle("get", ({ params }) => store.getTemplate(params.templateId))
      .handle("create", ({ payload: { id, sourceListId, name } }) =>
        store.createTemplate(id, sourceListId, name),
      )
      .handle("instantiate", ({ params, payload: { id, name } }) =>
        store.instantiateTemplate(params.templateId, id, name),
      )
      .handle("remove", ({ params, query }) =>
        store.removeTemplate(params.templateId, query.version),
      );
  }),
);
