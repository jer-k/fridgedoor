import { area } from "../endpoint-tool.ts";

const list = area("lists");

const template = area("listTemplates");

export const listTools = [
  list("list", "lists_list", {
    description: "List household shared lists and their revisions.",
    output: "lists",
  }),
  list("create", "lists_create", {
    description: "Create an empty shared list. Reuse the original ID and name on retry.",
    idempotent: true,
  }),
  list("get", "lists_get", {
    description: "Read a list with all its checked and unchecked items.",
  }),
  list("update", "lists_update", {
    description: "Rename a shared list using its current revision.",
    idempotent: true,
  }),
  list("remove", "lists_delete", {
    description:
      "Delete an empty list using its current revision. Remove checked and unchecked items first.",
    idempotent: true,
    conflictAdvice:
      "Refetch the list and remove any items before retrying with the current revisions.",
  }),
  list("addItem", "lists_add_item", {
    description:
      "Add one unchecked line to a list. Reuse the same item ID and original text on retry.",
    idempotent: true,
  }),
  list("addItems", "lists_add_items", {
    description:
      "Add up to 100 lines atomically and return added and skipped item IDs. Replay the exact ordered batch with the original request ID.",
    fields: {
      requestId:
        "Stable per-list request ID. Reusing it with changed content or ordering conflicts.",
      items: "Ordered lines with stable, distinct item IDs and exact text.",
      skipActiveDuplicates:
        "Skip exact text already present on unchecked items, including earlier lines in this batch.",
    },
    idempotent: true,
    conflictAdvice:
      "Check whether the request ID was used with a different batch or an item ID already exists.",
  }),
  list("updateItem", "lists_update_item", {
    description: "Set a list item's text and checked state using its current revision.",
    destructive: true,
    idempotent: true,
  }),
  list("removeItem", "lists_delete_item", {
    description: "Delete a list item using its current revision.",
    idempotent: true,
  }),
  list("getGrouped", "lists_get_grouped", {
    description:
      "Read list items grouped by aisle, with an unassigned section and layout revision.",
  }),
  list("createAisle", "lists_create_aisle", {
    description: "Add an aisle to a shared list using a client-generated aisle ID.",
    idempotent: true,
  }),
  list("updateAisle", "lists_update_aisle", {
    description: "Rename an aisle using its current revision.",
    idempotent: true,
  }),
  list("removeAisle", "lists_delete_aisle", {
    description: "Delete an aisle using its current revision. Its items become unassigned.",
    idempotent: true,
  }),
  list("reorderAisles", "lists_reorder_aisles", {
    description:
      "Set the full aisle order using the current layout revision from lists_get_grouped.",
    fields: { aisleIds: "Every current aisle ID, in the desired order." },
    idempotent: true,
  }),
  list("assignItemAisle", "lists_assign_item_aisle", {
    description: "Move an item to an aisle, or clear its assignment with a null aisle ID.",
    idempotent: true,
    destructive: true,
  }),
  template("list", "list_templates_list", {
    description: "List saved list templates and revisions.",
    output: "templates",
  }),
  template("create", "list_templates_create", {
    description:
      "Snapshot a source list as a reusable template. Reuse the same template ID and arguments on retry.",
    idempotent: true,
  }),
  template("get", "list_templates_get", { description: "Read a template and its saved lines." }),
  template("instantiate", "list_templates_instantiate", {
    description:
      "Create an independent list with unchecked copies of a template's lines. Reuse the same new list ID and arguments on retry.",
    idempotent: true,
  }),
  template("remove", "list_templates_delete", {
    description: "Delete a template using its current revision. Existing copies remain.",
    idempotent: true,
  }),
];
