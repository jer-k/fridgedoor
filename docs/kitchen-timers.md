# Shared kitchen timers API

The `kitchenTimers` group in `FridgedoorApi` manages independent named
timers for the household. Schemas are available at
`@fridgedoor/domain/kitchen-timers`. Use `HttpApiClient.make(FridgedoorApi)`
or call the same endpoints directly over HTTP.

| HTTP request                                | Typed client method                          | Success                              |
| ------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| `GET /api/kitchen-timers`                   | `kitchenTimers.list()`                       | `200` with `{ serverNowMs, timers }` |
| `GET /api/kitchen-timers/:timerId`          | `kitchenTimers.get({ params })`              | `200` with `{ serverNowMs, timer }`  |
| `POST /api/kitchen-timers`                  | `kitchenTimers.start({ payload })`           | `201` with `{ serverNowMs, timer }`  |
| `POST /api/kitchen-timers/:timerId/pause`   | `kitchenTimers.pause({ params, payload })`   | `200` with `{ serverNowMs, timer }`  |
| `POST /api/kitchen-timers/:timerId/resume`  | `kitchenTimers.resume({ params, payload })`  | `200` with `{ serverNowMs, timer }`  |
| `POST /api/kitchen-timers/:timerId/cancel`  | `kitchenTimers.cancel({ params, payload })`  | `204`                                |
| `POST /api/kitchen-timers/:timerId/dismiss` | `kitchenTimers.dismiss({ params, payload })` | `204`                                |

Start takes `{ id, name, durationMs }`. Generate a new random ID such as a
UUIDv4 for each timer. IDs have 1–128 ASCII characters, begin with a letter
or digit, and may include `_` and `-` after the first character. Use a
nonblank, single-line name of at most 120 UTF-16 code units. The API
preserves spaces, punctuation and case. Send an integer duration from
1 to 86,400,000 milliseconds (24 hours).

The list returns visible timers in ascending ASCII order by ID, independent of database locale.

Each timer has `id`, `name`, `durationMs`, `version`, `state`,
`deadlineMs` and `remainingMs`. Send the most recent `{ version }` in the
body of each action. Each committed action changes the timer's version.

| Effective state | Timing                                                           | Valid actions    |
| --------------- | ---------------------------------------------------------------- | ---------------- |
| `running`       | Server Unix deadline in milliseconds and positive remaining time | Pause or cancel  |
| `paused`        | `deadlineMs` is null and `remainingMs` is frozen                 | Resume or cancel |
| `expired`       | Original running deadline and zero remaining time                | Dismiss          |

The server starts the timer immediately and calculates expiry when its
clock reaches the deadline. An expired timer retains its current version
and stays visible until dismissed. Pause and cancel return `409` if the
deadline has passed by the time the server can apply the action, including
time spent waiting on a competing write. Resume sets a fresh deadline from
the frozen remaining time. Cancel and dismiss remove the timer from reads.

## Retries and reconnects

- Resend the same ID, name and duration if a start response is lost. A
  matching visible timer returns its current snapshot, including later
  actions or expiry. Different details or reuse of a removed timer's ID
  returns `409 Conflict`. Removed timers retain only their ID, terminal
  action and revision metadata.
- Resend the original action and version after a lost response. An exact
  retry of the last committed action succeeds with the current snapshot or
  the same `204`. An intervening action, stale version or invalid state
  returns `409`. Refetch before attempting a new action. Concurrent
  different actions with the same version can commit at most once.
- Reads of removed or unknown timers and actions on unknown IDs return
  `404 NotFound`. Malformed requests return `400`. Database failures return
  `503 DatabaseUnavailable`.
- Refetch on `ready` or `changed` from `GET /api/changes`. The stream
  signals committed starts and actions. Retries, rejected writes and time
  passing produce no invalidation. Refetch after reconnect or when the
  display wakes to establish a new timing reference.

## Displaying remaining time

Every snapshot includes the server Unix time `serverNowMs` used to
calculate its state. Responses use `Cache-Control: no-store`. For running
timers, use `deadlineMs - serverNowMs`
as the initial remaining time, then subtract elapsed time from the
client's monotonic clock (for example, `performance.now()`). To account
for network lag, the client can use the midpoint between its
request and response readings as its approximate anchor. Clamp the
display to zero and mark the timer expired locally when it reaches its
deadline. Use the latest version for dismissal and refetch if the server
returns a conflict. Leave paused timers at the supplied `remainingMs`.
On an active display, announce state changes such as expiry once to
assistive technology.

The dim clock quietly shows the number of finished timers. Expiry does
not wake the display or trigger a spoken announcement. A clock that
stays dim can count down offline from its last successful read and
refreshes when the household stream reconnects. When no view is watching
timers, the app discards the snapshot. The next dim session then waits
for a fresh read so a timer dismissed elsewhere cannot reappear.

The database stores the deadline or the paused remainder, so timers
survive server restarts. The server derives expiry on demand without
persisting ticks or scheduling a job. The API supplies state for displays
that are open or reconnect later.
