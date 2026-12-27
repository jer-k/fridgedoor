# Send meal ingredients to a shared list

In Meals, choose **Add ingredients** from the **…** menu beside **View recipe** on a planned meal with ingredient lines. Choose a list by name and uncheck anything you already have. The review flags text already on an unchecked list item and offers each identical ingredient line once. Checked list items are eligible again. Differences in quantity, case, spaces or punctuation remain separate lines. Review the selected lines and destination before adding them.

## Direct HTTP flow

Use the typed `HttpApiClient.make(FridgedoorApi)` operations or make the same HTTP requests from another client.

1. Read `GET /api/meals/:mealId` with `meals.get`. Keep the meal ID, version and ordered ingredient strings together for review.
2. Read `GET /api/lists` with `lists.list` and let the user choose a named destination. Read `GET /api/lists/:listId` with `lists.get` and flag ingredients whose text exactly equals an unchecked item. Let the user omit pantry ingredients. The browser also filters out active matches and offers each repeated string once.
3. Show the destination and selected strings for explicit confirmation. On a household `ready` or `changed` event, reread the meal and list. Refresh both before the first send and allow the user to review again if the meal version, list version or selection changed.
4. Send `POST /api/lists/:listId/items/batch` with `lists.addItems`. Assign one stable request ID and one stable ID per submitted line. Set `skipActiveDuplicates` to `true`. Keep the list ID and entire ordered payload until the outcome is confirmed.

For a meal with `1 can beans`, `3 limes`, `4 limes` and `6 tortillas`, the user might already have beans. If `3 limes` is active and `6 tortillas` is checked, the browser submits the following to `/api/lists/groceries/items/batch`.

```json
{
  "requestId": "taco-night-review-1",
  "skipActiveDuplicates": true,
  "items": [
    { "id": "review-1-limes", "text": "4 limes" },
    { "id": "review-1-tortillas", "text": "6 tortillas" }
  ]
}
```

The server checks exact active text again during the atomic batch. If another device adds `4 limes` just before this write, the response is `{"added":["review-1-tortillas"],"skipped":["review-1-limes"]}`. If the first response is lost, resend the exact request to the original list. The receipt returns the same ID arrays even if someone has since checked or edited an item. Reusing a request ID with changed content or ordering returns `409 Conflict` with the request ID in the typed error. A reused item ID also returns `409 Conflict`, with the item ID, and the batch rolls back. A missing destination returns `404 NotFound` with the list ID. See the [lists contract](lists.md) and [meal reads](dinners.md).

## Web integration

In both **Add ingredients** and **Weekly groceries**, choosing a destination or changing the selection starts a draft. Closing asks whether to discard it. **Keep editing** preserves the choices. If a send is unconfirmed, keeping the draft preserves the original request for retry. **Close without confirming** skips the question. A send in progress must finish before the dialog can close.

The planner passes the selected, versioned `Meal` and display density to `IngredientReview`. It keeps the same dialog instance while meal and dinner data refresh. Closing returns focus to the **…** menu button, or to the dinner editor button if that action disappeared after a plan change. The dialog uses the same open markup that the wall idle controller recognizes.

When a send is unconfirmed, **Retry add** sends the saved request to the original destination even if another device changes the meal or plan. A confirmed response reports the numbers added and skipped. **Close without confirming** discards the in-memory request, as does reloading or leaving the page. Items may already be saved, so check the original list before sending another batch.

## Review a week in Meals

Beside the Meals title, choose **Groceries**, then choose a
destination list. The review shows all seven dinner dates, including gaps
and meals without ingredient lines. Identical ingredient text shares a
heading and an exact count of unchecked items already on the chosen list.
Under that heading, each date, recipe and line number has its own **Add**
and **In pantry** choices. **Add all without matches** selects lines with
zero active matches and leaves pantry choices alone. You can still select
any matching line individually.

Choose **Review selection** to see exactly what will go to the named list.
The final **Add** button sends every approved line as a separate item.
A held key or press from the previous step cannot submit the confirmation.
Give the confirmation a moment to appear before tapping Add. If the check
fails, **Retry review** checks the same selection without sending it.
If another device changes the plan or list, the dialog footer shows how to
recover while you scroll. **Load latest review** keeps choices for source
lines that still exist and clears Add choices where active match counts
changed. If you choose another destination, mark the lines to add again.
Pantry choices carry over for lines that still exist. If a read fails, use
**Retry loading** to check the plan and list again. A successful send shows
the receipt count and refreshes list data.

If the send is unconfirmed, **Retry add** reuses the same destination,
review version and request ID, even after other household changes. The
open dialog keeps the draft while the display idles or the network
disconnects. Closing an unconfirmed review explicitly discards that
in-memory request. Check the original list before starting another send.

## Review a week over HTTP

Choose the first household-local date and a destination from `GET /api/lists`.
Call `dinners.reviewWeekGroceries({ payload })` or send
`POST /api/dinner-groceries/review` with a JSON body.

```json
{
  "start": "2026-12-14",
  "listId": "groceries",
  "pantryExcludedIds": []
}
```

The review reads seven consecutive dates starting at `start`, including
empty and cleared dates. The response contains `destination` with the named
list and its version, an opaque `reviewVersion`, the ordered `days`, and
`ingredients` in order of first appearance. Text dinners retain their text.
An unavailable library reference is marked `missingMeal` with its ID. A
linked meal with an empty recipe has `ingredientCount: 0`. These dates do
not contribute ingredient lines.

Each ingredient group preserves the original text, the total `count` of
occurrences and a `sources` entry for every dated line. Each source gives an
opaque `id`, its date, its one-based line in that meal and its
`pantryExcluded` flag. Repeated lines and repeated meals each contribute
their own sources. Differences in spacing, case, punctuation or quantity
make separate groups. The review leaves quantities as written.

`activeMatchCount` counts unchecked list items with exactly the group's text.
Every source is still selectable, including when there are active matches.
To record what the household already has, review again with the individual
source IDs in `pantryExcludedIds`. The server flags those lines with
`pantryExcluded: true`. Each ID is tied to the source date, meal revision
and line. A recipe edit or a switch to another recipe invalidates the old
source IDs for that date. Start a fresh review with an empty
`pantryExcludedIds` array after a conflict or an invalid pantry ID, then
confirm the current omissions.

## Commit approved weekly groceries

Show the user the list name and the proposed selection. Then call
`dinners.commitWeekGroceries({ payload })` or send
`POST /api/dinner-groceries/commit` with the same `start`, `listId`,
`pantryExcludedIds`, and `reviewVersion`. Include a fresh household-wide
`requestId` and 1–700 unique source IDs in `selectedIds`, in the desired
list order. For example, if a recipe has three `2 eggs` lines and the
household already has one, exclude that line and select the other two to
add two separate `2 eggs` items.

In one transaction the server checks all seven dinner slots, referenced
meal revisions and the destination's name and flat items. It rejects the
whole commit if the review changed. List aisle placement has no effect on
weekly review. Each selected source creates one unchecked, unassigned item
with the original text. A successful
commit returns `{ "listId": "...", "added": [{ "ingredientId": "...", "itemId": "..." }] }`
in selection order and publishes one household change.

- `409 WeekGroceriesChanged` gives the destination's `listId`. Review again
  from scratch and confirm the current omissions, selection and destination
  before a new commit.
- `400 InvalidWeekGroceries` reports an out-of-range week or invalid pantry
  or selection IDs. An unknown or pantry-excluded selection rejects the
  whole commit. `404 NotFound` reports a missing destination.
- If the response is lost, retry the exact body, including both array orders
  and the original `requestId`. The stored receipt is replayed even after
  recipe or plan edits, list deletion, or a server restart. Receipts store
  the result IDs and request digest. A committed ID reused with different
  arguments gives `409 Conflict` with the request ID.
