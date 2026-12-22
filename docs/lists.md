# Shared lists API

The `lists` group in `FridgedoorApi` exposes named household lists with free-text items. Its schemas are exported from `@fridgedoor/domain/lists`.

| Client method | HTTP request                              | Body fields or query                                  | Success                                    |
| ------------- | ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------ |
| `list`        | `GET /api/lists`                          |                                                       | `200` with list summaries ordered by ID    |
| `create`      | `POST /api/lists`                         | `id`, `name`                                          | `201` with a list summary                  |
| `get`         | `GET /api/lists/:listId`                  |                                                       | `200` with a list summary and `items`      |
| `update`      | `PUT /api/lists/:listId`                  | `name`, `version`                                     | `200` with the current summary             |
| `remove`      | `DELETE /api/lists/:listId`               | `?version=…` and optional `aislesVersion`             | `204`                                      |
| `addItem`     | `POST /api/lists/:listId/items`           | `id`, `text`                                          | `201` with the current item                |
| `addItems`    | `POST /api/lists/:listId/items/batch`     | `requestId`, `items`, optional `skipActiveDuplicates` | `200` with `added` and `skipped` ID arrays |
| `updateItem`  | `PUT /api/lists/:listId/items/:itemId`    | `text`, `checked`, `version`                          | `200` with the current item                |
| `removeItem`  | `DELETE /api/lists/:listId/items/:itemId` | `?version=…`                                          | `204`                                      |

A list summary has `id`, `name` and `version`. An item has `id`, `text`, `checked` and `version`. Detail reads return unchecked items first, with creation order within each group. Check an item by sending `checked: true` with its current `text` and `version`. To undo, send `checked: false` and the version returned by the check. New items start unchecked.

Generate an opaque ID on the client and keep it across retries. IDs and version tokens are 1–128 ASCII letters, digits, underscores or hyphens. List IDs are household-wide. Item and request IDs are scoped to one list. Names and item text are nonblank lines of at most 120 and 500 UTF-16 code units, respectively. The server preserves case, spaces and punctuation as submitted.

Each item has an independent version. Renaming a list changes its summary version. Adds, checks, edits and item deletes leave that version available for a later rename or list delete. Sending an unchanged value with its current version succeeds with the same version. After a conditional write times out, read the list to recover the current state and version.

The server replays a list creation or single-item add with the same ID and original name or text by returning the current record. This preserves any later rename, edit or check. Reusing the ID with different original content, or after deleting its record, returns a conflict. Only empty lists can be deleted. A list containing any item, including a checked item, returns `409 Conflict` even if the list version matches. Remove each item using its current version first. Deleting an empty list removes its batch receipts and aisles and reserves the list ID.

Empty aisles are saved even after the last item is removed. If the list has any active aisles, deletion requires the current `aislesVersion` from `getGrouped` alongside the list `version`. Show the household which aisles will be deleted before sending that revision. An omitted required revision or any stale supplied revision returns `409 Conflict`. Reload the catalog for review before asking again. Clients that send only the list version can still delete an empty list with no active aisles.

## Atomic batch add

Send a batch of 1–100 `{id, text}` entries with distinct item IDs. For a paste, generate an ID for each line, including repeated lines. The optional ingredient-transfer mode skips a line when its text is already present on an unchecked item or was added by an earlier entry in the batch. Text comparison is exact, including case, whitespace and quantity strings. Checked items are eligible to be added again with new IDs.

```http
POST /api/lists/groceries-1/items/batch
Content-Type: application/json

{
  "requestId": "taco-night-review-1",
  "skipActiveDuplicates": true,
  "items": [
    {"id": "limes-for-tacos", "text": "3 limes"},
    {"id": "tortillas-for-tacos", "text": "2 packs of tortillas"}
  ]
}
```

If `3 limes` is already unchecked, the server returns the submitted IDs as `{"added":["tortillas-for-tacos"],"skipped":["limes-for-tacos"]}`. Each array preserves input order. A skipped entry does not reserve its item ID. An item ID already used in that list causes the batch to fail and roll back, including in skip mode.

The server stores the result IDs and a SHA-256 digest of the ordered request in the same transaction as the added items. Batch receipts retain no item text. Retrying with the same `requestId`, ordered entries and skip setting returns that stored result, even if items have since been checked, edited or removed. An omitted skip setting is equivalent to `false`. Reusing the request ID with different entries, order or skip setting returns `409 Conflict`. Keep the original payload until the request has a confirmed result.

## Shopping by aisle

Use these additional methods on the typed `lists` client. Each list has its own manually named aisles. An item can belong to one aisle in its list or be unassigned.

| Client method     | HTTP request                                 | Body fields or query           | Success                                                      |
| ----------------- | -------------------------------------------- | ------------------------------ | ------------------------------------------------------------ |
| `getGrouped`      | `GET /api/lists/:listId/grouped`             |                                | `200` with `GroupedSharedList`                               |
| `createAisle`     | `POST /api/lists/:listId/aisles`             | `id`, `name`                   | `201` with `ListAisle`                                       |
| `updateAisle`     | `PUT /api/lists/:listId/aisles/:aisleId`     | `name`, `version`              | `200` with `ListAisle`                                       |
| `removeAisle`     | `DELETE /api/lists/:listId/aisles/:aisleId`  | `?version=…`                   | `204`                                                        |
| `reorderAisles`   | `PUT /api/lists/:listId/aisle-order`         | `aisleIds`, `version`          | `200` with the order and its current `version`               |
| `assignItemAisle` | `PUT /api/lists/:listId/items/:itemId/aisle` | `aisleId`, `assignmentVersion` | `200` with the current placement and its `assignmentVersion` |

The grouped read includes the list summary, `aislesVersion`, an ordered `aisles` array (including empty aisles), and an `unassigned` item array. Each aisle has `id`, `name`, `version` and `items`. Each item has its usual fields plus `aisleId` and `assignmentVersion`. Within each aisle and within Unassigned, unchecked items precede checked items, with creation order within each check state. Use `aisleId: null` to clear a placement.

Use the aisle's `version` to rename or remove it. Use the grouped read's `aislesVersion` as `version` when reordering. Send all current aisle IDs exactly once, in the desired order. The store also checks for repeated IDs before updating positions. New aisles append at the end. A reorder with a stale version or a set of IDs that differs from the current catalog returns a conflict with the list ID. The catalog version changes on create, rename, delete and reorder.

Use the item's `assignmentVersion` for placement writes. Checking, editing and deleting items use their regular `version`, including when undoing a check from the grouped view. Aisle operations preserve flat list and item versions and creation order. Placement only changes when explicitly assigned, cleared or when its aisle is removed. Existing items and items added by paste, templates and meal grocery transfer start unassigned. Templates capture item text.

Aisle IDs are scoped to a list. Retrying a create with the same ID and original name returns the current aisle, including after a rename or reorder. A different original name or a deleted ID returns a conflict. Assigning an item to a missing aisle, including an ID that exists only in another list, returns `404` with the aisle ID. Deleting an aisle moves its items to Unassigned and revises their placements atomically. Removing an item clears its saved placement. Deleted aisle and item IDs remain reserved in that list.

A stale aisle or placement version returns a conflict with the aisle or item ID. Sending the current value with its current version succeeds without a new revision or change event. After losing a conditional write response, use `getGrouped` to recover the current state before retrying. Each committed aisle or placement mutation publishes one household change event. Refetch the grouped read on `ready` or `changed`.

## Reusable list templates

Use the `listTemplates` group in `FridgedoorApi`. Its schemas are also exported from `@fridgedoor/domain/lists`.

| Client method | HTTP request                                       | Body fields or query         | Success                                    |
| ------------- | -------------------------------------------------- | ---------------------------- | ------------------------------------------ |
| `list`        | `GET /api/list-templates`                          |                              | `200` with summaries ordered by ID         |
| `create`      | `POST /api/list-templates`                         | `id`, `sourceListId`, `name` | `201` with the template and its lines      |
| `get`         | `GET /api/list-templates/:templateId`              |                              | `200` with the template and its lines      |
| `instantiate` | `POST /api/list-templates/:templateId/instantiate` | `id`, `name`                 | `201` with the current shared list summary |
| `remove`      | `DELETE /api/list-templates/:templateId`           | `?version=…`                 | `204`                                      |

A template summary has `id`, `name` and `version`. Template detail adds `items`, an array of strings in the source items' original creation order. Saving a template captures the current text of each checked and unchecked item, including repeated lines. Empty lists are valid sources. Later changes to the source have no effect on the saved template.

```http
POST /api/list-templates
Content-Type: application/json

{"id":"weekly-shopping","sourceListId":"groceries-1","name":"Weekly shopping"}
```

```http
POST /api/list-templates/weekly-shopping/instantiate
Content-Type: application/json

{"id":"shopping-2026-12-12","name":"Saturday shopping"}
```

Instantiation creates a standalone shared list with fresh item IDs and every item unchecked. The whole copy is committed together, including when the template has more than 100 lines. Use `GET /api/lists/:listId` to read or refresh the copy's items, then use the regular list endpoints to edit it.

Keep the same client-generated `id` and original payload when retrying either POST. A repeat template creation returns the original snapshot even if its source has since been deleted. A repeat instantiation returns the current list summary for the same copy, including after a rename or template deletion. All list edits and checks persist. Use a new ID for each additional copy. Instantiation IDs share the household-wide list ID space with ordinary list creation. Changing the source or name for a used template ID, or changing the template or name for a used copy ID, returns `409 Conflict` with the reused ID.

Delete a template using its current `version`. Its copies remain available. The server removes the saved name, lines and request digest, and reserves the template ID. Deleting a copy clears its own request digest and reserves its list ID. Replaying either POST against its deleted result returns `409 Conflict`. A missing source list or a fresh instantiation from a missing template returns `404 Not Found` with the missing resource ID. The household change stream emits `changed` for each committed template creation, deletion or first instantiation.

## Errors and change events

- Invalid path parameters, bodies or query parameters return `400`.
- A missing list, item or aisle returns `404` with `{"_tag":"NotFound","id":"…"}`.
- A stale version, a nonempty list deletion or conflicting ID reuse returns `409` with `{"_tag":"Conflict","id":"…"}`. For a conflicting batch replay, `id` is the request ID. For a reused item ID, it is the item ID.

Subscribe to the household stream at `GET /api/changes`. Fetch the desired lists after `ready` or `changed`. A committed list or item mutation sends `changed`. One batch sends one signal when it adds items. Retries, unchanged writes, skipped-only batches and failed writes leave the visible data and change stream as they were.

## Lists in the app

Open `/lists` for the household’s lists. Link to `/lists?list=<id>` to open a particular list. Links can also carry the existing `view` and `density` preferences.

Type or paste up to 100 items, one per line. Blank lines are ignored and repeated lines are added as separate items. While the page stays open, retrying an interrupted add uses the original request and item IDs. Discarding a draft leaves any saved items on the server. Check the list before submitting the same lines again. Tap a checked item to return it to the remaining items.

With idle return enabled, a wall display stays on Lists while a draft or write is pending, even on a different list. The page refreshes on household changes and after reconnecting. Item and rename drafts stay in the open Lists page when you switch lists or retry a save. If a list was renamed elsewhere, review its current name before resubmitting your draft.

If another device removes a list, its draft remains available to copy or discard for the rest of the current page visit. A different list can become active, but it never receives the removed list’s draft automatically.

The [weekly dinner groceries contract](meal-groceries.md#review-a-week-over-http)
uses the flat list and atomically adds up to 700 approved ingredient lines
after revalidating the review. Each selected line creates its own list item.
Weekly commits have their own household-wide request IDs and receipts.
