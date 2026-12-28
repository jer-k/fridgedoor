# Dinner plan and reusable meals API

Clients can plan dinner and maintain the meal library over HTTP. Use `Content-Type: application/json` for writes. The typed Effect client is `HttpApiClient.make(FridgedoorApi)` from the shared contract in `@fridgedoor/domain/api`. The dinner and meal schemas are available at `@fridgedoor/domain/dinners`.

## Dinner plan

Choose the date in the household’s calendar and send it as `YYYY-MM-DD`. The API uses the date exactly as supplied. For a relative date such as tonight, resolve the date in the [household time zone](household-time-zone.md) or the device’s zone if unset. Clients on different devices should send the same date for the same slot, regardless of their device time zones.

| HTTP request                                     | Typed client method                          | Result                                                                                                                               |
| ------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/dinners?from=2026-12-10&to=2026-12-17` | `dinners.list({ query: { from, to } })`      | `200`. One slot per date in ascending order, including empty slots. The range includes `from` and excludes `to` and spans 1–31 days. |
| `GET /api/dinners/2026-12-10`                    | `dinners.get({ params: { date } })`          | `200`. The slot for that date, even if empty.                                                                                        |
| `PUT /api/dinners/2026-12-10`                    | `dinners.set({ params: { date }, payload })` | `200`. The current slot after replacement or clear.                                                                                  |

Each slot has `date`, `version` and `dinner`. On a date that has never held a dinner, `version` and `dinner` are both `null`. A cleared slot has `dinner: null` and retains an opaque revision. Send exactly the slot revision you read, including `null` for a never-written date.

To put “Leftovers” on a date for the first time, send this body to the date’s `PUT` endpoint.

```json
{ "version": null, "dinner": { "kind": "text", "text": "Leftovers" } }
```

To use a meal from the library, send `dinner: { "kind": "meal", "mealId": "bean-tacos" }` with the date’s `version`. The response contains `dinner: { "kind": "meal", "meal": { ... } }`. The embedded meal has the same fields as the library response, including its own `version`. A meal edit appears on every date that references it and leaves those dates’ revisions intact.

To clear a date, send `dinner: null` with the date’s `version`. The response supplies the revision to use when planning dinner on that date again.

## Meal library

| HTTP request                | Typed client method                             | Result                                     |
| --------------------------- | ----------------------------------------------- | ------------------------------------------ |
| `GET /api/meals`            | `meals.list()`                                  | `200`. All reusable meals ordered by ID.   |
| `GET /api/meals/bean-tacos` | `meals.get({ params: { mealId } })`             | `200`. The meal with that ID.              |
| `POST /api/meals`           | `meals.create({ payload })`                     | `201`. The meal with its revision.         |
| `PUT /api/meals/bean-tacos` | `meals.update({ params: { mealId }, payload })` | `200`. The updated meal with its revision. |

The library sorts by ID in ASCII order on every database. You can edit a meal or clear its dinner slots. The API does not delete meals. Treat each revision as an opaque UUID.

Generate an ID once per meal and keep it for retries. Use 1–128 characters, starting with an ASCII letter or digit. The remaining characters can also include `_` and `-`. This example body creates a reusable meal.

```json
{
  "id": "bean-tacos",
  "name": "Bean tacos",
  "ingredients": ["1 can black beans", "6 tortillas", "2 limes"],
  "instructions": ["Warm the tortillas.", "Heat the beans.", "Serve with lime."],
  "prepMinutes": 15,
  "portions": 3
}
```

Meal responses contain `id`, `name`, `ingredients` and `version`, plus any saved `instructions`, `prepMinutes` and `portions`. For an update, send the full `name` and `ingredients` with the meal’s last-read `version`. Omit `ingredients` or send `[]` to save a meal without ingredient lines. Omit any recipe field on update to keep its current value. Older meals without recipe details return those fields as absent.

| Optional field | Accepted value                                                | To clear |
| -------------- | ------------------------------------------------------------- | -------- |
| `instructions` | Up to 100 ordered steps of up to 2,000 UTF-16 code units each | `[]`     |
| `prepMinutes`  | Whole minutes from 0 to 1,440                                 | `null`   |
| `portions`     | Whole portions from 1 to 100                                  | `null`   |

Cleared recipe fields are omitted from responses. Names and text dinners accept up to 200 UTF-16 code units. Ingredients accept up to 100 single lines of 500 UTF-16 code units each. Every name, dinner text, ingredient line and instruction step must contain non-whitespace text. Ingredient lines and instruction steps are stored in order with their spacing intact, including duplicates.

Older clients can edit meals through a server that supports recipes. Before rolling back to a server that predates recipes, back up the database. Editing a meal on that older server replaces the saved details and can erase its recipe.

## Conflicts and retries

Retry an unconfirmed write with the original ID or date, body and revision. An identical replay of the latest applied write succeeds and keeps the same revision. Preserve which recipe fields you supplied when replaying a meal write. A write using the current revision with identical content also keeps that revision. The response resolves any meal reference against the current library. Subsequent edits can make a replay stale.

- `409 Conflict` returns `{ "_tag": "Conflict", "id": "..." }` with the date or meal ID. Refetch the resource before attempting any overwrite. A create request that reuses a meal ID with different details also returns `409`.
- `404 NotFound` returns `{ "_tag": "NotFound", "id": "..." }` for a missing meal lookup, update or dinner reference.
- `400` rejects malformed requests. An empty, reversed or overlong range with correctly formed dates returns `{ "_tag": "InvalidDinnerRange", "maxDays": 31 }`.

Subscribe to `GET /api/changes` using server-sent events or the typed `changes.stream()` method. Refetch reads when the stream reports `ready` after subscribing or reconnecting, and when it reports `changed`. An actual dinner or meal write signals after committing. Replays and rejected writes leave the feed unchanged.

## Meals page and integration points

`/meals?date=2026-12-10` opens the Monday–Sunday week containing that date and highlights Thursday. Without `date`, the planner follows the same day as Today. The typed route is `AppRoute.Meals.href({ search: { date, view, density } })`. Week controls preserve `view` and `density`.

Under **Saved meals**, search by meal name or ingredient. **View recipe** opens a shareable Meals page with prep time, portions, ingredients and cooking steps. Copy its address to share the recipe within the household. **Meals** and browser Back return to the same spot in the week you opened it from. If a rename moves the link out of view, the page scrolls to it. After a reload, this uses the last 32 history positions in the tab when session storage is available. The tab remembers the search and the original week, even across a Monday rollover. Shared links omit the search and scroll position. A wall hold lasts through an edit and ends on leaving the recipe.

The page follows edits from other devices. If a refresh fails, the last confirmed recipe stays visible with **Try again**. A link to a missing recipe shows an unavailable message. Meals with no recipe details still work in the dinner planner. Use **New meal** or **Edit meal** to make changes. Enter one ingredient per line, including quantities, and use **Move up** or **Move down** to order the cooking steps. To clear saved prep time or portions, leave the corresponding field blank. Remove every step to clear the method.

If you close a changed dinner or recipe, **Keep editing** returns to the draft and **Discard** closes it. **Cancel** closes without asking. When the last save is unconfirmed, **Close** warns that it may already have been saved and that closing gives up the retry.

If another device changes the meal while you edit it, select **Review changes** at the foot of the form, then open **View current recipe** to review the latest version. **Keep my changes** retains your edited fields and brings in current values for the other fields. **Use current recipe** replaces your draft with the saved version. If a save is unconfirmed, **Retry save** sends the same change again. If a new recipe was saved and then edited elsewhere before the retry, **Keep my changes** reapplies only your edits since that first save attempt.

Choose **Add ingredients** from the **…** menu beside **View recipe** on a meal with ingredient lines. [Review the ingredients](meal-groceries.md), choose a shared list and uncheck items you already have. To shop for several dinners at once, use [weekly groceries](#weekly-groceries).

## Tonight on Today

Today shows the household dinner for the current board date, including when a person filter is active. It reads the date slot directly, updates after dinner or meal edits on another device, and advances at midnight in the board’s time zone or when the display wakes. Select Tonight to open the planned recipe, or the dated week for a text dinner or an empty slot. The link keeps the current task view and display density.

## Weekly groceries

**Groceries** beside the Meals title opens the seven dates
shown by the planner and sends selected ingredient occurrences to a shared
list. See [the weekly review flow](meal-groceries.md#review-a-week-in-meals).

Review seven planned dinner dates against a named shared list, record pantry
omissions and explicitly commit the approved ingredients through the
[weekly groceries endpoints](meal-groceries.md#review-a-week-over-http).
