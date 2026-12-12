# Shared countdowns API

The `countdowns` group in `FridgedoorApi` manages named, one-off dates such as a birthday, vacation or school break. The schemas are available at `@fridgedoor/domain/countdowns`. Use `HttpApiClient.make(FridgedoorApi)` for the typed client or call the same endpoints directly over HTTP.

| HTTP request                          | Typed client method                                 | Success                           |
| ------------------------------------- | --------------------------------------------------- | --------------------------------- |
| `GET /api/countdowns`                 | `countdowns.list()`                                 | `200` with an array of countdowns |
| `GET /api/countdowns/:countdownId`    | `countdowns.get({ params })`                        | `200` with one countdown          |
| `POST /api/countdowns`                | `countdowns.create({ payload })`                    | `201` with the current countdown  |
| `PUT /api/countdowns/:countdownId`    | `countdowns.update({ params, payload })`            | `200` with the current countdown  |
| `DELETE /api/countdowns/:countdownId` | `countdowns.remove({ params, query: { version } })` | `204`                             |

Countdowns have `id`, `name`, `date` and `version`. The date is a valid Gregorian `YYYY-MM-DD` value with no time or time zone. List reads include past dates, sorted by ascending date and then by ID in ASCII order. Use a nonblank, single-line name of at most 120 UTF-16 code units. Spaces, case and punctuation are preserved.

Use the display’s time zone to find its local calendar date. Subtract that date from each target in calendar days, without converting elapsed hours to days. Zero means “Today” for the entire date, even across a daylight-saving change. Negative results are past dates. Keep them available for management and skip them when finding the next upcoming countdown.

Generate and retain a fresh random ID such as a UUIDv4 for each new countdown. IDs contain 1–128 ASCII characters and start with a letter or digit. Later characters may also include `_` and `-`. Each countdown has its own opaque version. Keep the last-read version with any edit or delete request.

```http
POST /api/countdowns
Content-Type: application/json

{"id":"b0c21dd4-31f2-4ddd-99bf-73d6e6a27013","name":"Spring break","date":"2032-04-02"}
```

```http
PUT /api/countdowns/b0c21dd4-31f2-4ddd-99bf-73d6e6a27013
Content-Type: application/json

{"name":"Spring break","date":"2032-04-03","version":"24f9190e-1d31-47e9-85cd-333dc88291c2"}
```

Use the returned version in `DELETE /api/countdowns/b0c21dd4-31f2-4ddd-99bf-73d6e6a27013?version=…`.

## Retries and changes

- Retry creation with the same ID, original name and original date. The server returns the current record, including any later edits. Different original details or reuse of a deleted ID return `409 Conflict`. Generate a fresh ID for a new countdown after deletion.
- Retry an edit with the original body and version. The latest applied edit can be replayed while its result is current. An unchanged edit with the current version keeps that version. For a stale version, refetch and review the countdown before writing again.
- Retry a delete with the same version. The server retains only the deleted ID and its last version, so an exact retry returns `204`, even after a restart. A different delete version returns `409`.
- A missing countdown returns `404 NotFound` on read or edit. Deleting an ID that never existed also returns `404`. These errors and `409 Conflict` include the `id` and `_tag`. Malformed requests return `400`, and database failures return `503 DatabaseUnavailable`.

Subscribe to `GET /api/changes` and refetch countdowns after `ready` or `changed`. Each committed creation, edit or deletion signals a change. Retries, unchanged edits and rejected writes leave the stream unchanged.

## In the app

Open **Settings → Countdowns** to add a name and date, edit a countdown, or
confirm its deletion. Past dates stay in this list. If someone changes a
countdown while you edit it, review the current version before saving your
draft. If a request loses its response, **Retry** resends the same change.

**Today** shows the nearest countdown whose date is today or later. The
number of days follows the display's local calendar, including when a day is
shorter or longer around daylight saving. The card reads **Today** until the
target date ends. Countdown changes refresh open displays automatically.
