# Calendar core

The calendar package models iCalendar events as JSON. It has no dependency on
the app or its server. Import Schemas, types and tagged errors from
`@fridgedoor/calendar/model` in clients that consume expanded occurrences.
That entry point has no recurrence or ICS dependencies. The root export also
provides recurrence and series edits, which use the runtime's Temporal
implementation. The ICS codec has its own entry point and works without Temporal.

## Expansion and edits

- `expand` accepts a half-open range of instants. An event with duration
  overlaps when it starts before the upper bound and ends after the lower bound.
  An instantaneous event belongs to the window containing its start. Use
  `expandDates` to construct a range from local dates in a zone. Date and
  floating values are interpreted in the required `timeZone`. All four edit
  functions also require options with an explicit `timeZone`. Supply the
  household time zone when interpreting date and floating values.
- The default and maximum output size is 10,000 occurrences per expansion.
  A smaller limit can be supplied. A range over its limit fails with
  `OccurrenceLimitExceeded` rather than returning partial results. The adapter
  separately limits rule traversal to 250,000 iterations or candidate
  evaluations and reports the same error if that budget is exhausted.
- Zoned rules recur at their local time. A spring gap shifts the actual start
  forward by the gap length and a fall fold uses the earlier offset. A fold's
  later instant, such as an occurrence end, is represented in UTC when the
  local value would resolve to the earlier instant.
- An ID encodes the event UID and the original recurrence key as a JSON tuple.
  Zoned and UTC keys normally use the same canonical UTC instant. Date and
  floating keys retain their original date or local time. A gap key also
  retains the original wall time so two slots can resolve to the same instant
  without sharing an ID.
- RDATEs augment the rule, EXDATEs remove starts, and overrides apply to the
  remaining original slots. A period RDATE supplies its own end or duration.
  Moving an override keeps its original key. An override whose original slot
  is absent from the series still appears as an overridden occurrence when
  its patched times overlap the range. Missing times use the recurrence ID
  and series duration. Cancelled and excluded overrides stay hidden. Local
  whole-series and following edits discard overrides that no longer match
  the resulting series.
- An edit following a COUNT-limited occurrence bounds the original rule with
  an inclusive UNTIL at its last retained rule slot. The replacement COUNT
  subtracts the preceding rule slots, including slots excluded by EXDATE.
  A split at an additional RDATE anchors the new rule on that selected start.
  The caller can supply a distinct nonempty `newUid`. The default is
  `${uid}_R${stamp}`, using the original split slot formatted as
  `YYYYMMDDTHHMMSSZ` in UTC for zoned or UTC starts, `YYYYMMDDTHHMMSS` for
  floating starts, and `YYYYMMDD` for dates.
- Expansion, edits, and rule and ICS parsing return typed failures for
  recognized input errors. Unexpected exceptions propagate to the caller.

## ICS

The codec preserves unmodelled properties, parameters, and components in
`extra`. It emits CRLF and folds lines at 75 UTF-8 octets. It retains supplied
VTIMEZONE components and uses bundled definitions to supply missing ones.
Windows TZIDs in the common mappings resolve to IANA zones. For a custom name
with a VTIMEZONE, each explicit time is converted to UTC using that definition.
For an unresolved name, the wall time is interpreted in UTC.

A recurring custom zone without an IANA mapping therefore expands on a UTC
schedule after import. Its original VTIMEZONE remains in `extra`. The
`RANGE=THISANDFUTURE` parameter is preserved on import and export. Expansion
treats that override as a single occurrence. RFC leap-second times are outside
the supported value formats.

## SQL persistence

`@fridgedoor/calendar/sql` provides `CalendarStore`, an Effect service using
`SqlClient`. Supply a SQLite or Postgres driver layer. Use
`CalendarStore.layerMigrated({ tablePrefix })` to migrate before opening the
store, or call `migrateCalendar({ tablePrefix })` at startup and provide
`CalendarStore.layer({ tablePrefix })` separately.

The default prefix is `calendar_`. A prefix starts with a lowercase letter
and may contain lowercase letters, digits and underscores, up to 32
characters. The configured tables are `<prefix>calendars`, `<prefix>events`,
`<prefix>overrides`, `<prefix>sync_state`, `<prefix>remote_events` and
`<prefix>migrations`. Table
names are escaped as SQL identifiers. Each prefix has its own migration
history. Append new migration IDs and preserve shipped migrations.

- Calendar, event and override JSON is encoded and decoded through the model
  Schemas. Calendar reads and writes return `{ value, version }`. An event's value
  contains its master `event` and `overrides`. Creation requires an unused ID
  or UID. Updates and deletes take the current opaque version. A duplicate
  creation or stale write fails with `StaleWrite` and a missing row with
  `NotFound`. Invalid preserved ICS in a calendar, event or override fails
  with `IcsError` and rolls back the write.
- `occurrences(range, calendarIds?)` accepts the same instant range and read
  zone as `expand`. The store filters by calendar and conservative time
  bounds, then uses the recurrence engine. A series qualifies when its master
  bounds or an active override's patched bounds overlap the range. The store
  loads all overrides for each qualifying series so it can suppress originals
  moved or cancelled in the window. Cancelled overrides have null bounds.
  Floating and all-day times use conservative bounds across read zones.
  Infinite series have no end bound. COUNT rules beyond the bound calculation's
  work budget use the maximum supported instant. Explicit IDs use one SQL
  binding regardless of list size. A host can instead supply a
  `SqlClient` fragment that selects calendar IDs as an `id` column, so a
  database-derived filter runs in the candidate query.
- `editSeries(calendarId, uid, version, timeZone, edit)` applies one scope
  (`this`, `cancel`, `following` or `all`) atomically and returns the
  resulting versioned series. Splits return the shortened original first.
- `importIcs(calendarId, version, text)` atomically upserts one VCALENDAR.
  Masters replace the stored master for the same UID. Detached occurrences
  patch a master from the document or the store, replacing overrides with
  the same recurrence key. A detached occurrence without a master is stored
  as a standalone event. Omitted UIDs and override keys are retained, including
  when uploading a complete feed through this merge operation. Detached-only documents preserve calendar metadata.
  The result returns the count of affected UIDs and the new calendar version.
  Event and sync-state writes also rotate the calendar version, so a
  concurrent write invalidates an older import or delete precondition.
- `exportIcs(calendarId)` serializes the stored masters and overrides and
  fails with `IcsError` if stored data cannot be serialized.
- `getSyncState` returns the versioned provider cursor, ETag, Last-Modified,
  last successful sync timestamp, last error and consecutive failure count,
  or null if uninitialized. `putSyncState` takes the expected version, with
  null meaning creation.
- `applyRemoteChanges(calendarId, calendarVersion, stateVersion, state, changes?)`
  mirrors provider objects for a synced calendar. Each `RemoteItem` has a
  provider `id`, the `seriesId` of its master, an `etag` and a
  `RemoteMaster` or `RemoteInstance` entry. With `replace`, the upserts are
  the complete set. `removals` remove objects, and removing a series ID also
  removes its instances. The store rebuilds every affected series from the
  mirror in one transaction: a master with its instances as overrides, or
  each instance as a standalone event while its master is absent. A master
  whose UID is already taken falls back to its provider ID. Series that
  fail validation are skipped and returned in `skipped`. Unchanged series
  keep their versions, and a sync without visible changes neither rotates
  the calendar version nor notifies. Without `changes`, only the sync state
  is written. `listRemoteItems(calendarId)` returns where each provider
  object is stored, with its ETag, for conditional writes.
- `changes` is a process-local stream. It emits `ready` once subscribed and
  `changed` after committed calendar writes. Consecutive notifications may
  coalesce. Clients can refetch on initial connection and reconnection. A
  host that has its own data can merge this stream with its own signals.

For the fridgedoor HTTP API, `CALENDAR_ICS_MAX_BYTES` sets the maximum
`text/calendar` upload and subscription download size in bytes (default 10 MiB). Larger uploads receive 413. The `calendars` and `members` occurrence query filters each accept up
to 200 IDs and intersect when both are present.

## Layout

Import the pure functions from `@fridgedoor/calendar/layout`. Use Gregorian
`YYYY-MM-DD` dates, `YYYY-MM` months and IANA display zones. A date range has
an inclusive `from` and exclusive `to`.

Timed occurrences now include required `startInstant` and `endInstant` fields,
serialized as second-precision UTC strings ending in `Z`. These resolve the
actual `start` and `end` values, including overrides, floating read-zone
interpretation, gaps and repeated hours. All-day occurrences carry date starts
and ends. The HTTP response uses the same Occurrence schema. Both layout and UI
use `Intl.DateTimeFormat` and standard JavaScript dates in the browser.

| Function                                              | Result                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `monthWeeks(month, options?)`                         | Four to six complete, contiguous weeks with leading and trailing dates. Locale week information wins when available. Otherwise pass `weekStartsOn` (Sunday is 0) or use the Monday default.                                                                                     |
| `dayColumns(occurrences, day, zone, options?)`        | Timed rectangles on a shared 1440-minute wall-clock axis. Each overlap group packs into first-fit columns. `columnCount` is the group's width and `columnSpan` expands through free columns.                                                                                    |
| `nowPosition(instant, day, zone)`                     | Wall-clock minutes for an ISO instant or epoch milliseconds, or `undefined` when the instant falls outside the local date.                                                                                                                                                      |
| `allDayLanes(occurrences, rangeDays, zone, options?)` | A row of ascending, contiguous dates and first-fit lanes for all-day events and timed events touching multiple local dates, with a starting `column`, `columnSpan` and edge continuation flags per bar. Set `includeSingleDayTimed: true` to pack single-date timed events too. |
| `dayOverflow(lanes, maxVisible)`                      | Each row date's `visible` bars within the first `maxVisible` lanes and a `hiddenCount` for an overflow trigger.                                                                                                                                                                 |
| `agendaGroups(occurrences, range, zone)`              | Nonempty groups in date order. Each day's all-day entries sort first, then timed entries by actual start. Multi-day events appear on each occupied date with independent `continuesBefore` and `continuesAfter` flags.                                                          |

Column and lane indexes start at zero. Positive-duration events use exclusive
ends. An event ending at local midnight has no segment on the next day.
A zero-duration event belongs to its start date.

`dayColumns` clips events to each instant interval belonging to the display
date. A segment's `top` is the wall-clock minute of its clipped start. Its
`height` is the elapsed duration of the clipped segment, raised to
`options.minHeight` (default 1 minute) and limited to the space remaining
before minute 1440. Packing uses those rectangles. The two 1:30 AM instances
on a fall-back day share a row and pack side by side when both have height.
A 1:50 AM daylight time to 1:10 AM standard time event starts at minute
110 and occupies 20 elapsed minutes. A spring-forward hour has no timed starts.
A date can have several disjoint segments, such as at the St. John's midnight
fold. Continuation flags describe each segment's clipping in instant time.

## Headless Agenda

Import `Agenda` from `@fridgedoor/calendar/ui`. The view uses the UI subpaths
shipped with the package's `effect` dependency (`^4.2.0`). This entry also
exports `AgendaNoDeps` and the `AgendaProps`, `AgendaModel`, `AgendaMessage`
and `AgendaEvents` schemas and types. Both component names refer to the same
component because it needs no domain Layers.

Pass occurrences as `{ occurrence, colour? }` entries. Colour accepts CSS hex
notation. Supply the date `range`, display `zone`, formatting `locale` and a
UTC `now` to decide which display date is today. Optional `selectedDay` and
`selectedOccurrence` props control the selection flags. The optional `labels`
object supplies localized `agenda`, `allDay` and `continues` strings. Handle
`PressedDay({ day })` and `PressedOccurrence({ day, calendarId, occurrenceId })`
in `onEmit`. Including the calendar and display day distinguishes repeated
occurrence IDs from separate calendars and copies shown on successive dates.

The `view: (agenda) => …` callback supplies all markup, as it does for Effect
UI Kit components. Call a part with one of your own builders, apply classes
or add attributes, and supply children. Give each date's list item the key
`day.day` and each occurrence's row the key `item.key`.

```ts
view: (agenda) =>
  agenda
    .root(h.section.class("household-agenda"))
    .children(
      agenda.days.length === 0
        ? agenda.empty(h.p).children("No events in this range.")
        : agenda
            .list(h.ul)
            .children(
              agenda.days.map((day) =>
                day
                  .group(h.li.key(day.day))
                  .children(
                    day.heading(h.h2).children(day.button(h.button).children(day.label)),
                    day
                      .list(h.ul)
                      .children(
                        day.items.map((item) =>
                          item
                            .row(h.li.key(item.key))
                            .children(
                              item
                                .button(h.button)
                                .children(
                                  item.timePart(h.span).children(item.time),
                                  item.titlePart(h.span).children(item.title),
                                ),
                            ),
                        ),
                      ),
                  ),
              ),
            ),
    );
```

Use native buttons for day and event activation. The day heading labels its
event list. Agenda keeps one tab stop across its day and event buttons. Up and
Down move in list order. Left and Right jump to the previous or next shown
day's button. Home and End go to the first and last button. Moves stop at the
edges. Enter and Space activate the focused button through native clicks.

### Styling contract and default theme

The root carries `data-calendar-root` and `data-view="agenda"`. Stable
`data-part` values are `root`, `day-list`, `empty`, `day`, `day-heading`,
`day-button`, `event-list`, `event-row`, `event`, `event-time` and
`event-title`. State attributes appear independently with empty values
when true: `data-today`, `data-all-day`, `data-continues-before`,
`data-continues-after`, `data-selected` and `data-focused`.

Import `@fridgedoor/calendar/ui/base.css` for calendar layout and mechanics.
Add `@fridgedoor/calendar/ui/default.css` for the neutral theme and system fonts.
The theme follows `prefers-color-scheme`. Set `data-theme="light"` or
`data-theme="dark"` on the root or an ancestor to override it. Set
`data-density="standard"` or `data-density="wall"` on the root or an ancestor.
Wall density uses larger text, spacing and 56px targets. Standard targets are
at least 44px.
The theme exposes these custom properties:

| Purpose           | Custom properties                                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Surfaces and text | `--fd-calendar-surface`, `--fd-calendar-text`, `--fd-calendar-muted-text`, `--fd-calendar-grid-line`                                     |
| State             | `--fd-calendar-focus-ring`, `--fd-calendar-today`, `--fd-calendar-selected`, `--fd-calendar-now-line`                                    |
| Dimensions        | `--fd-calendar-radius`, `--fd-calendar-font-size`, `--fd-calendar-min-target-size`, `--fd-calendar-slot-height`, `--fd-calendar-spacing` |
| Occurrence colour | `--fd-calendar-event-accent`, `--fd-calendar-event-bg`, `--fd-calendar-event-text`                                                       |

Coloured event buttons expose the raw `--fd-calendar-event-color`. The default
theme derives the accent, mixes 12% accent into the active surface (15% for
TimeGrid), and uses the theme’s foreground for readable text. Slot height and
the now-line colour are reserved for the time grid.

## Headless month grid

Import `MonthGrid` or `MonthGridNoDeps` from `@fridgedoor/calendar/ui/month`.
Pass a controlled Gregorian `month` (`YYYY-MM`), a display `zone`, a
formatting `locale`, a UTC `now`, and expanded `occurrences` in the Agenda
format. Include occurrences for the adjacent dates shown in the first and
last rows. An explicit `weekStartsOn` overrides the locale (Sunday is 0).
The fallback is Monday on runtimes without locale week information.
`showWeekNumbers` displays ISO week numbers for the Monday in each row.
`maxVisible` defaults to two lanes per week row. Set it to zero to display
only per-day overflow counts. A skipped civil date remains in the Gregorian
grid. Timed bars omit that date and all-day dates keep their calendar meaning.

Use a `div` for the grid root, its header, week rows and cells. The
`view` argument gives you a localized `title`, header and weekday parts,
and `weeks`. Each week has a `weekRow` and `days`. Each date has a
`dayCell`, a native `dayNumber` button, an `events` list of lane segments
starting in that cell, and an optional `overflow` trigger. Keep its date
button, event buttons and overflow trigger inside its cell. Use `week.key`,
`day.day` and `event.key` as keys. Draw `weekNumberHeader` and each
`weekNumber.part` first when supplied.

- `PressedDay({ day })` reports the date button. `selectedDay` controls selection.
- `PressedOccurrence({ day, calendarId, occurrenceId })` reports the first date
  of the pressed segment and its calendar-scoped identity. Pass the same
  shape to `selectedOccurrence` to select the segment.
- `PressedOverflow({ day })` lets the consumer decide how to display that
  day's events.
- `RequestedMonth({ month, day })` is emitted when PageUp or PageDown
  requests another month, or an arrow leaves the visible grid. Set the
  `month` prop to accept the request. Focus moves to the requested day if
  the user is still in the grid.

Date buttons use one roving tab stop. Arrows move by a day or a week.
`direction="rtl"` reverses horizontal movement. Home and End move to the
edges of the week. Event and overflow buttons are in the normal tab order.
Enter and Space activate buttons. Dates, weekdays and counts use `Intl`.
Supply translated `labels.allDay`, `labels.continues` and `labels.week`
as needed. `labels.overflow` is a visible template such as `+{count} more`.
`labels.overflowLabel` takes accessible templates indexed by
`Intl.PluralRules` categories, with `other` as the fallback.

## Headless mini-month navigator

Import `MiniMonth` or `MiniMonthNoDeps` from
`@fridgedoor/calendar/ui/mini-month`. The navigator uses `effect/ui/kit`. Pass
`month`, `zone`, `locale` and `now`, plus optional `selectedDay`,
`weekStartsOn` and `busyDays` (an array of Gregorian dates). The navigator
composes UI Kit's Calendar for its date grid, native presses, roving focus,
direction and keyboard paging. Draw the localized `title` in the `heading`
part and use its `grid` table with `thead`, `tbody`, `weekRow`,
`dayCell` and `dayNumber`. Use `previous` and `next` on native buttons.

Handle `PressedDay({ day })` to update `selectedDay` and
`RequestedMonth({ month })` to accept navigation. The consumer can also
change the month when an outside date is picked. Busy dates carry
`data-has-events` and an accessible description. Use `labels.hasEvents`,
`labels.previous` and `labels.next` to translate the status and controls.

### Month styling and paging

Both views accept Gregorian months from `0001-01` through `9998-12`
inclusive. They keep full weeks at the limits and disable date buttons for
padding outside the range. Keyboard navigation clamps to the nearest
supported date. MiniMonth disables Previous in the first month and Next
in the last month.

Both views use the shared base and default stylesheets, theme tokens and wall
density described above. Their roots expose
`data-calendar-root` and `data-view="month"` or `"mini-month"`.
Both expose `root`, `header-row`, `weekday-header`, `week-row`,
`day-cell` and `day-number` parts. Month adds `week-number`, `event` and
`overflow-trigger`. Mini-month adds `heading`, `grid`, `previous` and
`next`. Day states are independent `data-today`, `data-selected`,
`data-outside-month`, `data-weekend` and `data-past` flags. Event bars
also expose `data-continues-before`, `data-continues-after`, `data-all-day`
and `data-selected`. Month supplies the three Agenda event colour tokens
and layout values `--fd-calendar-row-count`, `--fd-calendar-event-row`
and `--fd-calendar-event-span`. Mini-month's busy dot accepts
`--fd-calendar-busy-dot`. The theme uses CSS subgrid for MonthGrid's lanes.

## Composing with Pager and DragArea

The [Paged month](../../apps/web/test/recipes/paged-month.cases.ts),
[Paged week](../../apps/web/test/recipes/paged-week.cases.ts), and
[Draggable week](../../apps/web/test/recipes/draggable-week.cases.ts) Storybook
recipes draw both packages' public parts in consumer code.

Use `@fridgedoor/calendar/paging` for Gregorian date arithmetic. `shiftMonth`
preserves the day number where possible and clamps it at month end.
`shiftWeek` shifts by seven dates. `monthAtPage` and `pageOfMonth` map
between signed indices and months, and `weekAtPage` and `pageOfWeek`
map between signed indices and weeks starting on the anchor's weekday.
Page zero starts in the anchor month or on the anchor date. Within the
calendar's supported range, converting an index to a period and back returns
the same index. A date inside a period maps to that period's index.
The shift functions and page-to-period functions throw a RangeError when the
resulting month or date falls outside years 0001 through 9999.

Keep one index in the parent and accept Pager's `RequestedPage({ index })`
by updating it. Each page uses its own index to derive MonthGrid's `month`
or TimeGrid's `startDay`. Keep the Pager and its track mounted and key the
pages by absolute index. Map MonthGrid's `RequestedMonth({ month, day })`
through `pageOfMonth(anchor, month)`. Opt into TimeGrid's PageUp and PageDown
handling with `pageNavigation: true` in week view and map
`RequestedWeek({ startDay, day, minutes? })` through `pageOfWeek(anchor, startDay)`.
Apply Pager's bounds to both kinds of requests. The recipes use consumer
refs to focus the requested day on the newly active page. In week view,
focus the slot at the requested wall-clock minutes when supplied, with the
same day's header as the fallback.

Apply the DragArea and calendar parts to the same builder, such as
`event.button(area.item(h.button, event.occurrenceId))` in TimeGrid. Apply
the calendar part last to preserve the chip's roving tab stop and selection.
For a month, use `event.event` on each event and `dayCell` on each date.
Give DragArea a unique zone ID for each rendered target and look up the
drop target in the consumer's model. Use these calendar fields and attributes:

| Element                   | Fields and attributes                                                                                                                                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MonthGrid day cell        | `day`, `data-calendar-day`                                                                                                                                                                                             |
| TimeGrid day column       | `day`, `data-calendar-day`                                                                                                                                                                                             |
| TimeGrid time slot        | `day` from the enclosing column, `minutes` from the slot, `data-calendar-day`, `data-calendar-minute`                                                                                                                  |
| TimeGrid all-day strip    | `data-calendar-start-day`. Render each day's optional `allDayCell` before the events for a drop zone with `data-calendar-day`. Give the cells a minimum height so an empty row accepts drops.                          |
| Event chip in either grid | `occurrenceId`, `data-calendar-occurrence`. Both equal `calendarOccurrenceId(occurrence)`, a JSON tuple of calendar ID and occurrence ID shared by all rendered segments. Keep each segment's own `key` for rendering. |

The calendar root export provides the Temporal-based edit helpers:

- Check `isMovableCalendar(source)` when attaching the item and again before
  applying the drop. ICS, Google and CalDAV sources are read-only.
- `moveOccurrenceTimes(occurrence, target, { timeZone })` returns the start and
  end fields of an edit. A `date` keeps the event kind and puts a timed
  occurrence on that date at the start clock the grid shows, so it stays on
  the dropped cell. The result keeps the event's own value kind and zone.
  An `all-day` target rounds timed elapsed duration up to whole days with
  a minimum of one day. A `slot` target makes an occurrence timed and
  converts each all-day date to 24 elapsed hours. Timed-to-timed moves keep
  the exact elapsed duration, and all-day-to-all-day moves keep the
  number of dates.
- Slots floor to the selected day's `slotMinutes` increment, which must be
  a whole number from 1 through 1440. Date and slot targets use the move's
  `timeZone` as the grid's zone. Pass `timeZone` in the target when the
  grid shows another zone. Both paths use the earlier offset on a fold.
  A slot in a gap lands at the first valid instant, matching TimeGrid.
  A date-only move shifts a nonexistent start clock forward by the gap
  length, matching date-based recurrence. An endpoint in the later fold
  may be returned as UTC to preserve the exact instant. If the consumer
  knows the original event zone after this normalization, pass it as
  `eventTimeZone` in the move options.
- `moveOccurrence(master, overrides, occurrence, target, { timeZone })`
  calls the existing occurrence edit at the original `recurrenceId` for
  recurring events. The resulting override retains that ID on repeated
  moves. For a standalone event it edits the master. If persistence is
  remote, send the start/end patch through the existing `this` or `all`
  edit action with the current version.

## Feed synchronization

`@fridgedoor/calendar/sync` works with `CalendarStore` and an Effect
`HttpClient`. The HTTP transport must surface redirects. The fetch helper
selects manual redirect mode when using Effect's `FetchHttpClient`.
Hosts should supply `options.checkDestination(url)` to reject unsafe
destinations before the initial request and each redirect. The default
allows any HTTP or HTTPS destination. Server transports should also
enforce the policy on the addresses they actually connect to.

- `normalizeIcsFeedUrl(address)` maps `webcal://` and `webcals://` to HTTPS
  and accepts HTTP or HTTPS without URL userinfo.
- `syncIcsFeed(calendarId, url, { maxBytes, timeoutMs?, maxRedirects? })`
  downloads and applies a feed. The defaults are 20 seconds and five
  redirects. The byte limit applies to the streamed, decompressed body.
  The timeout covers the redirect chain and body. Each response is
  released when its request scope closes.
- `fetchIcsFeed(url, options, validators?)` returns a downloaded snapshot or
  a 304. `applyIcsFeed(id, calendarVersion, previousSyncState, response)`
  commits it under the current versions. Hosts can fetch unconditionally
  when creating a subscription or switching URLs, then apply the result
  within the transaction that saves the address.
- A successful snapshot replaces all masters and overrides by UID and
  recurrence key. Local display metadata is retained. The store compares
  decoded events and keyed overrides, so identical series keep their
  versions and deterministic occurrence IDs. Calendar metadata from the
  feed's preserved ICS components participates in change detection.
  References to the configured or effective feed URL are removed from
  passthrough ICS properties, parameters and components before storage.
- A 304 advances the last successful sync time and clears any previous
  failure. A 304, an identical snapshot, or a failed fetch does not emit a
  calendar change notification. Failure leaves the last valid snapshot
  and HTTP validators in place and increments the consecutive failure count.
  Validators are sent only to the exact effective URL that supplied them.
- `IcsFeedError.kind` identifies URL, destination, network, HTTP status, size, timeout,
  redirect, parse or storage failures. Error summaries omit feed URLs.
  Storage calls can also fail with SQL errors or optimistic-write errors.

## Google Calendar

`@fridgedoor/calendar/google` reads Google calendars into `CalendarStore`.
It uses Effect `HttpClient`, `Schema` and WebCrypto, with no Node APIs, and
is not reachable from the `model`, `layout` or `ui` entry points.

### Credentials

Every request asks the `GoogleAccessToken` service for a token. The service
has two operations: `get` returns a `Redacted` access token, and
`invalidate(token)` drops a token that Google answered with 401. Requests
retry once with a new token. Provide one of these Layers:

- `GoogleAccessToken.layerRefreshToken({ clientId, clientSecret, refreshToken, tokenUrl? })`
  refreshes from a stored refresh token. It caches each access token until
  60 seconds before it expires (`refreshMarginSeconds`) and refreshes once
  for concurrent callers. `makeRefreshTokenProvider` builds the same
  service as an Effect, for hosts that keep one per account.
- `GoogleAccessToken.layerStatic(token)` always supplies one token, for tests
  or hosts that manage tokens elsewhere.

A host with its own token source, such as a hosted relay or a secrets
manager, provides its own `GoogleAccessToken` implementation:

```ts
const RelayToken = Layer.effect(
  GoogleAccessToken,
  Effect.gen(function* () {
    const relay = yield* MyRelay;

    return GoogleAccessToken.of({
      get: relay.accessToken.pipe(
        Effect.mapError(
          () => new GoogleAuthError({ kind: "network", message: "Relay unavailable" }),
        ),
      ),
      invalidate: (token) => relay.discard(token),
    });
  }),
);
```

Failures are `GoogleAuthError`s. `kind: "revoked"` means Google answered
`invalid_grant`, and its message mentions the 7-day expiry of tokens from
clients in Testing mode. Tokens, secrets and codes are `Redacted` and never
appear in error messages.

### OAuth helpers

- `makePkce` generates a 43-character verifier and its S256 challenge, and
  `randomUrlToken()` a random `state`.
- `authorizationUrl({ clientId, redirectUri, scopes, state, codeChallenge, loginHint? })`
  builds the consent URL with `access_type=offline` and `prompt=consent`.
  `googleCalendarScopes` holds `calendar.events` and
  `calendar.calendarlist.readonly`.
- `exchangeCode({ clientId, clientSecret, code, codeVerifier, redirectUri })`
  returns the refresh token, access token and granted scopes. It fails with
  kind `scope` unless every calendar scope was granted.
- `listCalendars(options?)` pages through `calendarList.list`. The primary
  calendar's ID is the account's email address.

### Sync

`syncGoogleCalendar(calendarId, googleCalendarId, options?)` syncs into an
existing local calendar. Supply `GoogleAccessToken`, an `HttpClient` and
`CalendarStore`. Options are `maxBytes` per response (default 10 MiB),
`timeoutMs` per request (default 20 seconds), `pageSize`, `maxPages`, an
`apiUrl` for tests, and `allowDestination(url)` to veto destinations.

- Without a stored token, it lists every event with `singleEvents=false` and
  `showDeleted=true`, paging to the end, and replaces the mirror.
- With a token, it requests changes since `syncToken`. A 410 runs the full
  listing instead, which also removes events deleted while the token was
  stale. The old events stay until the full listing succeeds.
- Changes from every page are applied in one transaction, and the new
  `nextSyncToken` is stored as the sync-state `cursor` in the same
  transaction. A failed page stores nothing.
- A failure keeps events and token, records the message in `lastError` and
  increments `failureCount`. `GoogleCalendarError.kind` is `rateLimited`
  for 429 and 403 `rateLimitExceeded`/`userRateLimitExceeded`, `unavailable`
  for 5xx, and `network` or `timeout` for transport failures. These are
  retryable (`isRetryableGoogleError`), and `retryAfterSeconds` echoes
  `Retry-After`. Other kinds are `revoked`, `client`, `auth`, `forbidden`,
  `notFound`, `http`, `tooLarge`, `destination`, `response` and `storage`.
  Messages contain no tokens, URLs or calendar IDs.

### Event mapping

`mapGoogleEvent(event, { calendarId, timeZone })` maps one event resource:

- A master or single event uses `iCalUID` as its UID and carries title,
  description, location, confirmed or tentative status and transparency.
  Other fields are dropped.
- Timed values keep their wall time in `start.timeZone` or `end.timeZone`,
  falling back to the calendar's zone from `events.list`. A time in the
  second occurrence of a repeated hour is stored in UTC. All-day events use
  dates with exclusive ends.
- `recurrence` lines go through the ICS codec, so RRULE, RDATE and EXDATE
  match ICS imports. EXRULE is ignored, and other lines skip the event.
- An instance with `recurringEventId` becomes an override keyed by
  `originalStartTime`. It also carries a standalone copy, used while its
  master is missing, as for an invitation to one occurrence.
- A timed instance whose original start falls in the interval projected from
  a spring-forward gap uses a UTC recurrence ID. Expansion prefers an exact
  slot at that instant. Otherwise it matches the gap slot and keeps the
  slot's original identity. Older mirror entries are updated when Google
  returns the instance again in an incremental or full sync.
- A cancelled instance becomes a cancelled override. A cancelled master or
  single event is removed with its instances.
- Unmappable events are skipped and reported in the sync result.

The Google event `id` and `etag` of every master and instance are kept in
`<prefix>remote_events`, so later writes can use `If-Match`. Mapping omits
attendees, reminders, colours, conference data and attachments.

### Testing

`@fridgedoor/calendar/testing/google` exports the in-process fake Google
server used by the package tests. It simulates the token endpoint,
`calendarList`, `events.list` paging, sync tokens, 410s, rate limits and
401s with no network access.

## CalDAV

`@fridgedoor/calendar/caldav` discovers and reads VEVENT collections using
Effect `HttpClient`. Supply `CalDavCredentials.layerBasic(username, password)`
with a `Redacted` password, or provide the credential service through a
custom Layer. Use a transport that surfaces redirects. The library sets
manual redirect mode for `FetchHttpClient`.

`discoverCalendars(baseUrl, options?)` follows the
[RFC 6764 discovery path](https://datatracker.ietf.org/doc/html/rfc6764)
from `/.well-known/caldav` to the principal and calendar homes. It returns
absolute collection hrefs, display names, colours, sync-collection support
and any available sync tokens or change tags. The iCloud preset takes
`iCloudCalDavUrl` and `{ preset: "icloud" }`. Authentication is scoped to the
original origin, with HTTPS iCloud partition hosts also eligible for the
preset. A network policy can veto each destination through
`allowDestination(url)`.

`syncCalDavCalendar(calendarId, calendarHref, options?)` also needs a
`CalendarStore` and an existing calendar. Pass the original discovery
`baseUrl` and, when known, `supportsSyncCollection`. With
[RFC 6578](https://datatracker.ietf.org/doc/html/rfc6578) support it follows
truncated pages with their continuation tokens and starts a full replacement
when the stored token expires. Other servers use a calendar query and diff
ETags, with `getctag` as a shortcut for unchanged collections. Multiget
downloads groups of up to 50 resources. All successful changes and the new
cursor commit together. A failed request keeps the previous cursor and
mirror. HTTP 429 and 503 errors carry a parsed `retryAfterSeconds` when
provided.

The ICS codec maps one object href and ETag to one UID with the master and
its detached overrides. A lone detached VEVENT can appear as a standalone
event. Resources with several masters or several detached VEVENTs without
a master are skipped. The sync result reports malformed individual
resources by href. Invalid multistatus documents fail the attempt because
they cannot be used to establish a complete change set. No-op syncs preserve
calendar and event versions while recording the last successful sync time.

The XML reader uses `saxes` for namespace handling and rejects DTDs. It
bounds nesting and checks decoded bytes before parsing. `maxBytes` defaults
to 10 MiB per response and `timeoutMs` to 20 seconds per request, including
redirects. The CalDAV entry point has no Node or DOM dependencies and is
outside the browser calendar module graph.

## Headless Week and Day time grid

Import `TimeGrid` or `TimeGridNoDeps` from `@fridgedoor/calendar/ui/time-grid`.
The subpath also exports the props, Model, messages and events schemas.
Pass a Gregorian `startDay`, `zone`, `locale`, and `occurrences` as
`{ occurrence, colour? }` entries. `view: "week"` defaults to seven
consecutive dates and `view: "day"` defaults to one. Set `dayCount` to any
integer from 1 to 7. `slotMinutes` defaults to 30 and
`maxAllDayLanes` defaults to 2. All-day events and timed events spanning
display dates appear in the all-day strip. Pass `selectedDay`,
`selectedSlot` or `selectedOccurrence` to control selection. The optional
`labels` object accepts `grid`, `scroll`, `allDay`, `scrollToNow` and
`overflow` (the word after the localized `+N` count).

Pass `editableOccurrenceIds` with the result of `calendarOccurrenceId` for each
editable occurrence. Optionally key `editableOccurrenceVersions` by those IDs
to cancel a pickup when a peer changes the source. Render the supplied
`eventBox`, `resizeHandle`, all-day cells, change markers and live preview
status with the buttons. Pointer movement snaps to quarter hours independently
of the slot size. A 400 ms touch hold starts a pickup. Early movement remains
available for scrolling. Escape cancels. A pointer on a target too small for
direct manipulation opens the day's schedule through `PressedDay`.

A drop emits `RequestedOccurrenceChange` with the original event target as
`source` and a proposed `change`. A timed move supplies a new start, a resize
an exclusive end (1440 means midnight), and a date-only move a new first day.
Activating the resize control without dragging emits `RequestedOccurrenceResize`
with the event target. The caller reviews dates, resolves time zones, chooses
a recurrence scope and persists changes.

| Event               | Payload                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------- |
| `PressedDay`        | `{ day, groupKey? }` from the adjoining date header or a timed group.                                |
| `PressedSlot`       | `{ day, minutes, instant }`, where minutes is the slot's wall-clock row and instant is a UTC string. |
| `PressedOccurrence` | `{ day, calendarId, occurrenceId, segment? }` from an event button.                                  |
| `PressedOverflow`   | `{ day, hiddenCount }` from a date's overflow button.                                                |

A strip bar reports the first date it covers in the rendered range. If
one occurrence has multiple buttons on the same date, the first omits
`segment` and the others report 1, 2 and so on. Use
`timeGridOccurrenceKey(event)` to match the press to the button part's
`key` when returning focus from a dialog.

A repeated slot resolves to its earlier instant. A slot in a skipped local
hour resolves to the first valid instant after the gap. For example, the
2:30 AM slot on the Los Angeles spring-forward day resolves to 3:00 AM.
Events always use their resolved instants and include both offsets in their
accessible time label when they cross an offset change.

Use the `view` callback to supply markup. The root accepts a section or
an equivalent named region. Inside it, use `frame` around `schedule`,
which holds `dayBand` followed by the focusable `scroller`. Render
`dayHeaders` and `allDayStrip` within `dayBand`. Put each day's `header`
button in the headers, with the part's compact `label`. The strip takes
`allDayLabelPart`, spanning `allDayEvents`, and each `days[i].overflow`
button when present. The scroller holds `timeline`, which takes
`timeAxis` with its `hours` labels, and every `days[i].column`.
Render each day's slot and event buttons inside its column, followed by
the optional `nowLine` part. Use the supplied keys for controls and
the ISO date for columns. The `scrollToNow` button can sit outside the
scroller so it stays in view.

Stable `data-part` values include `day-header`, `all-day-strip`,
`time-axis`, `hour-label`, `day-column`, `time-slot`, `event`,
`overflow-trigger`, and `now-line`. Events also have `event-time`
and `event-title` parts. The root sets `data-calendar-root` and
`data-view`. True state flags appear independently as empty attributes
(`data-today`, `data-selected`, `data-past`, `data-all-day`,
`data-continues-before`, `data-continues-after`). Selection is exposed
with `aria-pressed` on the native buttons. Up and Down navigate a day's
headers, strip controls, slots and events. Left and Right move between
dates at the corresponding wall time, or to the adjoining date heading.
Home and End move to the first and last control of the day.

While the page is visible, TimeGrid reads Effect's Clock on mount and when
the displayed dates or zone change. A future grid wakes when its first
local date arrives. The clock updates on minute boundaries while the grid
includes today. Hiding the page pauses the timer, and showing it again
refreshes the clock immediately. A pinned grid keeps its focus and scroll
position at midnight. The first clock reading skips each scroll area that contains
focus. A focused day header keeps its column in view while the timeline
still moves to its starting hour. Skipped positioning does not run on later
ticks. Initial positioning and explicit scroll requests move the
timeline vertically to the current wall time when today is in the range or
`scrollToHour` (default 7).
Consumers with a horizontally scrolling `frame` can set `scrollToCurrentDay`
to also reveal today's `column` in that frame. Render the `frame` and
`column` parts alongside the `scroller` and `axis` for this adjustment.

TimeGrid uses `@fridgedoor/calendar/ui/base.css` for its schedule layout. Add
`@fridgedoor/calendar/ui/default.css` to apply the theme tokens above.
`--fd-calendar-slot-height` sets the height of one slot and therefore the
vertical time scale. `--fd-calendar-min-target-size` sets its lower bound,
with at least 44px in standard density and 56px in wall density.
`--fd-calendar-hour-gutter` controls the time axis width. Each slot is a
rail one target wide at the start of its column, and event cards pack into
the rest of the column, so a slot stays tappable beside them. Event cards use
`--fd-calendar-event-accent`, `--fd-calendar-event-bg` and
`--fd-calendar-event-text`. Give the root a definite block size, including
when composing it inside a horizontal Pager.

Each day exposes `eventColumnCount`, the largest number of simultaneous timed
event columns on that day, or zero on a day with no timed events. A consumer
can use this count to reserve space for touch targets in a custom layout.

Timed entries expose `startTime`, the localized start clock in the grid's
zone, alongside the full `time` label. The `short` flag means the visible
interval takes up less than two thirds of a slot. A wrapper can use these
fields to place a compact label beside an interval while keeping the full
time in the accessible name.

Set `fitTimedEvents: true` to summarize clusters of overlapping appointments
whose lanes are too narrow. Render each day's `laneMeasure` on a span inside
its `column`. The measurement uses the column's width after subtracting
`--fd-calendar-column-unit`, which is the width reserved for the slot rail.
Set `--fd-calendar-min-event-lane` to the minimum readable width of an event
lane. It defaults to `--fd-calendar-target`. A lone appointment always keeps
its event button.

Inside each column, render `eventGroups` alongside individual `events`. Each
group exposes `key`, `label`, a native `button` part (`data-part="timed-group"`),
and `intervals` with keys and decorative span parts
(`data-part="grouped-interval"`). Render the intervals before the group
button. The button's accessible name includes its calendar date and the
wall-clock range covered by its intervals. To translate the captions, set
`labels.groupedEvents` with a `{count}` placeholder and
`labels.groupedEventsA11y` with `{events}`, `{range}` and `{date}`.
Use the `groupKey` in `PressedDay` to return dialog focus to that group button.
If an event dialog's opener joins a group, find the group whose `intervals`
include the opener's key. Use the matching day header if the opener and its
group are both absent. When a focused event or resize handle joins a group
as the grid updates, focus moves to the group button. If a focused group
disappears, focus moves to the day header.

By default the grid never scrolls horizontally. Day columns share the available width
equally, so horizontal gestures stay free for a Pager. A comfortable width
is roughly `dayCount × 90px` plus the hour gutter, which is about 76px at
the default font size. That leaves room for the slot rail and an event card
in each column. Seven days fit a portrait tablet (about 720px and wider).
On a phone, pass a smaller `dayCount` such as 3 or 1. The library does not detect the viewport. The
focusable timeline scroller uses `touch-action: pan-y pinch-zoom` so a
vertical gesture scrolls and a horizontal gesture can page. The Pager
composition is a workbench example.
