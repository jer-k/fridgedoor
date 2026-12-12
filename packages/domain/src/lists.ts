import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { Conflict, NotFound } from "./calendar.ts";

/** Opaque client-assigned identifier for a list, an item or a batch request. */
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

const missing = NotFound.pipe(HttpApiSchema.status(404));

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const writeErrors = [missing, conflict] as const;

const listParams = { listId: ListId };

const itemParams = { ...listParams, itemId: ListId };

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
    query: precondition,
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
) {}
