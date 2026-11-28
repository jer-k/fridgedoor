# Calendar core

The calendar package models iCalendar events as JSON. It has no dependency on
the app or its server. The model and ICS codec work without Temporal. Recurrence
and series edits use the runtime's Temporal implementation.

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
