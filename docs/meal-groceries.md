# Send meal ingredients to a shared list

In Meals, choose **Add ingredients** beside **Edit dinner** on a planned meal with ingredient lines. Choose a list by name and uncheck anything you already have. The review flags text already on an unchecked list item and offers each identical ingredient line once. Checked list items are eligible again. Differences in quantity, case, spaces or punctuation remain separate lines. Review the selected lines and destination before adding them.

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

The planner passes the selected, versioned `Meal` and display density to `IngredientReview`. It keeps the same dialog instance while meal and dinner data refresh. Closing returns focus to **Add ingredients**, or to the dinner editor button if that action disappeared after a plan change. The dialog uses the same open markup that the wall idle controller recognizes.

When a send is unconfirmed, **Retry add** sends the saved request to the original destination even if another device changes the meal or plan. A confirmed response reports the numbers added and skipped. **Close without confirming** discards the in-memory request, as does reloading or leaving the page. Items may already be saved, so check the original list before sending another batch.
