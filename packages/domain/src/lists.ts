import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, NotFound } from "./calendar.ts";

/** Opaque identifier for a list, list item, aisle, list template or batch request. */
export const ListId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,128}$/u));

const singleLine = (maximum: number) =>
  Schema.String.check(
    Schema.isMaxLength(maximum),
    Schema.isPattern(/^[^\r\n\u0085\u2028\u2029]+$/u),
    Schema.isPattern(/\S/u),
    Schema.makeFilter((value) => value.isWellFormed() && !value.includes("\0"), {
      expected: "well-formed Unicode without NUL characters",
    }),
  );

/** A list's nonblank display name, up to 120 UTF-16 code units. */
export const ListName = singleLine(120);

/** One free-text item line, up to 500 UTF-16 code units. */
export const ListItemText = singleLine(500);

const version = ListId;

const precondition = { version };

/** Shared list metadata. The revision tracks changes to the list's name. */
export const SharedList = Schema.Struct({ id: ListId, name: ListName, version });

/** Decoded shared list metadata. */
export type SharedList = typeof SharedList.Type;

/** Client-supplied identity and text for one new list item. */
export const NewListItem = Schema.Struct({ id: ListId, text: ListItemText });

/** Decoded input for adding an item. */
export type NewListItem = typeof NewListItem.Type;

const itemDetails = { text: ListItemText, checked: Schema.Boolean };

/** A list item with its check state and independent revision. */
export const ListItem = Schema.Struct({ id: ListId, ...itemDetails, version });

/** Decoded item returned by list reads and item writes. */
export type ListItem = typeof ListItem.Type;

/** List detail, with unchecked items first and creation order within each group. */
export const SharedListDetail = Schema.Struct({
  ...SharedList.fields,
  items: Schema.Array(ListItem),
});

/** A manually named aisle in one list, with its own revision for rename and removal. */
export const ListAisle = Schema.Struct({ id: ListId, name: ListName, version });

/** Decoded aisle metadata. */
export type ListAisle = typeof ListAisle.Type;

/** An item's independent placement revision and its aisle, if assigned. */
export const ListItemAssignment = Schema.Struct({
  aisleId: Schema.NullOr(ListId),
  assignmentVersion: version,
});

/** Decoded aisle placement. */
export type ListItemAssignment = typeof ListItemAssignment.Type;

/** A flat list item with the additional fields required to edit its aisle placement. */
export const GroupedListItem = Schema.Struct({ ...ListItem.fields, ...ListItemAssignment.fields });

/** Decoded item in the grouped list. */
export type GroupedListItem = typeof GroupedListItem.Type;

/** Store view with ordered aisles and unassigned items, each with unchecked items first. */
export const GroupedSharedList = Schema.Struct({
  ...SharedList.fields,
  aislesVersion: version,
  aisles: Schema.Array(
    Schema.Struct({ ...ListAisle.fields, items: Schema.Array(GroupedListItem) }),
  ),
  unassigned: Schema.Array(GroupedListItem),
});

/** Decoded store view for one shared list. */
export type GroupedSharedList = typeof GroupedSharedList.Type;

/** The exact new aisle order and its catalog revision. */
export const ListAisleOrder = Schema.Struct({
  aisleIds: Schema.Array(ListId).check(
    Schema.makeFilter((ids) => new Set(ids).size === ids.length, {
      expected: "distinct aisle IDs",
    }),
  ),
  version,
});

/** A batch with a retry key, distinct item IDs and optional exact active-text skipping. */
export const AddListItems = Schema.Struct({
  requestId: ListId,
  items: Schema.Array(NewListItem).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(100),
    Schema.makeFilter((items) => new Set(items.map((item) => item.id)).size === items.length, {
      expected: "items with distinct IDs",
    }),
  ),
  skipActiveDuplicates: Schema.optionalKey(Schema.Boolean),
});

/** Decoded atomic batch request. */
export type AddListItems = typeof AddListItems.Type;

/** Submitted IDs grouped by outcome, in their original order within each group. */
export const AddListItemsResult = Schema.Struct({
  added: Schema.Array(ListId),
  skipped: Schema.Array(ListId),
});

/** Metadata for an immutable list template. */
export const ListTemplate = Schema.Struct(SharedList.fields);

/** Decoded metadata for an immutable list template. */
export type ListTemplate = typeof ListTemplate.Type;

/** A template and its captured item text in creation order, including repeated lines. */
export const ListTemplateDetail = Schema.Struct({
  ...ListTemplate.fields,
  items: Schema.Array(ListItemText),
});

/** Create a named template by snapshotting an existing list. The ID doubles as the retry key. */
export const CreateListTemplate = Schema.Struct({
  id: ListId,
  sourceListId: ListId,
  name: ListName,
});

/** The new list's independently chosen name and ID. The ID doubles as the retry key. */
export const InstantiateListTemplate = Schema.Struct({ id: ListId, name: ListName });

const missing = NotFound.pipe(HttpApiSchema.status(404));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const writeErrors = [missing, conflict] as const;

const listParams = { listId: ListId };

const itemParams = { ...listParams, itemId: ListId };

const aisleParams = { ...listParams, aisleId: ListId };

/** Shared list reads, metadata writes, and independent item mutations. */
export class ListsGroup extends HttpApiGroup.make("lists").add(
  HttpApiEndpoint.get("list", "/api/lists", { success: Schema.Array(SharedList) }),
  HttpApiEndpoint.post("create", "/api/lists", {
    payload: Schema.Struct({ id: ListId, name: ListName }),
    success: SharedList.pipe(HttpApiSchema.status(201)),
    error: conflict,
  }),
  HttpApiEndpoint.get("get", "/api/lists/:listId", {
    params: listParams,
    success: SharedListDetail,
    error: missing,
  }),
  HttpApiEndpoint.put("update", "/api/lists/:listId", {
    params: listParams,
    payload: Schema.Struct({ name: ListName, ...precondition }),
    success: SharedList,
    error: writeErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/lists/:listId", {
    params: listParams,
    query: { ...precondition, aislesVersion: Schema.optionalKey(version) },
    success: HttpApiSchema.NoContent,
    error: writeErrors,
  }),
  HttpApiEndpoint.post("addItem", "/api/lists/:listId/items", {
    params: listParams,
    payload: NewListItem,
    success: ListItem.pipe(HttpApiSchema.status(201)),
    error: writeErrors,
  }),
  HttpApiEndpoint.post("addItems", "/api/lists/:listId/items/batch", {
    params: listParams,
    payload: AddListItems,
    success: AddListItemsResult,
    error: writeErrors,
  }),
  HttpApiEndpoint.put("updateItem", "/api/lists/:listId/items/:itemId", {
    params: itemParams,
    payload: Schema.Struct({ ...itemDetails, ...precondition }),
    success: ListItem,
    error: writeErrors,
  }),
  HttpApiEndpoint.delete("removeItem", "/api/lists/:listId/items/:itemId", {
    params: itemParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: writeErrors,
  }),
  HttpApiEndpoint.get("getGrouped", "/api/lists/:listId/grouped", {
    params: listParams,
    success: GroupedSharedList,
    error: missing,
  }),
  HttpApiEndpoint.post("createAisle", "/api/lists/:listId/aisles", {
    params: listParams,
    payload: Schema.Struct({ id: ListId, name: ListName }),
    success: ListAisle.pipe(HttpApiSchema.status(201)),
    error: writeErrors,
  }),
  HttpApiEndpoint.put("updateAisle", "/api/lists/:listId/aisles/:aisleId", {
    params: aisleParams,
    payload: Schema.Struct({ name: ListName, ...precondition }),
    success: ListAisle,
    error: writeErrors,
  }),
  HttpApiEndpoint.delete("removeAisle", "/api/lists/:listId/aisles/:aisleId", {
    params: aisleParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: writeErrors,
  }),
  HttpApiEndpoint.put("reorderAisles", "/api/lists/:listId/aisle-order", {
    params: listParams,
    payload: ListAisleOrder,
    success: ListAisleOrder,
    error: writeErrors,
  }),
  HttpApiEndpoint.put("assignItemAisle", "/api/lists/:listId/items/:itemId/aisle", {
    params: itemParams,
    payload: ListItemAssignment,
    success: ListItemAssignment,
    error: writeErrors,
  }),
) {}

const templateParams = { templateId: ListId };

/** Snapshot shared lists and create independent lists from the saved templates. */
export class ListTemplatesGroup extends HttpApiGroup.make("listTemplates").add(
  HttpApiEndpoint.get("list", "/api/list-templates", { success: Schema.Array(ListTemplate) }),
  HttpApiEndpoint.post("create", "/api/list-templates", {
    payload: CreateListTemplate,
    success: ListTemplateDetail.pipe(HttpApiSchema.status(201)),
    error: writeErrors,
  }),
  HttpApiEndpoint.get("get", "/api/list-templates/:templateId", {
    params: templateParams,
    success: ListTemplateDetail,
    error: missing,
  }),
  HttpApiEndpoint.post("instantiate", "/api/list-templates/:templateId/instantiate", {
    params: templateParams,
    payload: InstantiateListTemplate,
    success: SharedList.pipe(HttpApiSchema.status(201)),
    error: writeErrors,
  }),
  HttpApiEndpoint.delete("remove", "/api/list-templates/:templateId", {
    params: templateParams,
    query: precondition,
    success: HttpApiSchema.NoContent,
    error: writeErrors,
  }),
) {}
