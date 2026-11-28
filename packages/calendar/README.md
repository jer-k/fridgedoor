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
`<prefix>overrides`, `<prefix>sync_state` and `<prefix>migrations`. Table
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
  in full-feed imports. Detached-only documents preserve calendar metadata.
  The result returns the count of affected UIDs and the new calendar version.
  Event and sync-state writes also rotate the calendar version, so a
  concurrent write invalidates an older import or delete precondition.
- `exportIcs(calendarId)` serializes the stored masters and overrides and
  fails with `IcsError` if stored data cannot be serialized.
- `getSyncState` returns the versioned cursor, provider etag and last sync
  time, or null if uninitialized. `putSyncState` takes the expected version,
  with null meaning creation.
- `changes` is a process-local stream. It emits `ready` once subscribed and
  `changed` after committed writes. Consecutive notifications may coalesce.
  `notifyChange` lets a host publish the same signal for its own mutations.
  Clients can refetch on initial connection and reconnection.

For the fridgedoor HTTP API, `CALENDAR_ICS_MAX_BYTES` sets the maximum
`text/calendar` upload size in bytes (default 10 MiB). Larger uploads receive 413. The `calendars` and `members` occurrence query filters each accept up
to 200 IDs and intersect when both are present.
