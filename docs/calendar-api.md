# Edit event location and notes through the Calendar API

Events store optional `location` and `description` strings. Calendar displays
`description` as plain text and renders line breaks. To set either field when
creating an event, include it in `event` in the `POST /api/calendars/{calendarId}/events`
body, alongside the schedule and other details. The request body contains the
event and its `overrides` array.

The examples use `curl` and `jq` against a local server. Substitute the calendar
ID and event UID from your local calendar. The same operations are available on
the `events` group of the [typed `FridgedoorApi` client](../packages/domain/src/api.ts).

## Update a one-off event

Read the stored event, change the notes, and remove the location by dropping the
property from the replacement. The replacement carries the entire event and its
overrides, including the fields you want to keep and the version you read.

```sh
set -o pipefail
event_url='http://localhost:3000/api/calendars/family/events/picnic'
curl -fsS "$event_url" |
  jq -e '.value.event |= (.description = "Bring water\n\nMeet by the gate." | del(.location))' |
  curl --fail-with-body -sS -X PUT -H 'Content-Type: application/json' --data-binary @- "$event_url"
```

## Guard departure preparation when replacing an event

Before a move, resize or undo, read the event and its
[departure preparation](departure-preparation.md). Add `reviewedPreparationVersion`
to the replacement alongside `value` and `version`. Use the checklist’s
`version`, including null for a new checklist. Send null for unavailable
preparation. Omitting the field preserves the original unchecked behavior.

The event write locks the event before comparing the checklist revision, so
a new or changed link can cause HTTP 409 even if the event version still
matches. Read both resources again and confirm any loss of links before
resubmitting. A successful replacement invalidates the links even when
restoring earlier times. Chores and their completion records remain intact.
Repeating events cannot have preparation links.

## Edit a repeating event

Send a scoped patch to `POST /api/calendars/{calendarId}/events/{uid}/edit` with
the current stored version and an explicit `timeZone`. Use the `recurrenceId`
returned by `GET /api/occurrences` for your selected instance. It identifies the
original slot, even if an individual edit has moved the displayed start.

For **This event**, the following command updates the location and clears notes.
An empty string explicitly clears the field for that occurrence, including any
notes it would have inherited. Omitted keys keep their existing values or continue
to inherit from the master.

```sh
set -o pipefail
series_url='http://localhost:3000/api/calendars/family/events/fridgedoor-11112222-1234-4abc-9abc-123456789abc'
zone='America/Los_Angeles'
slot='{"_tag":"ZonedDateTime","value":"2026-12-12T09:00:00","timeZone":"America/Los_Angeles"}'
curl -fsS "$series_url" |
  jq -e --arg zone "$zone" --argjson slot "$slot" '
    {version, timeZone: $zone, edit: {
      scope: "this", recurrenceId: $slot, patch: {location: "Main pool", description: ""}
    }}' |
  curl --fail-with-body -sS -H 'Content-Type: application/json' --data-binary @- "$series_url/edit"
```

For **This and following**, use `scope: "following"` with that same original
`recurrenceId`. You can supply `newUid` to name the following series when the
operation splits it. For **All events**, use `scope: "all"` and omit
`recurrenceId`. These scopes update the master for the applicable occurrences.
Existing individual patches keep their field values, including explicit clears.
An empty string clears a master field for occurrences that inherit it.

Every write uses a version from the corresponding stored event. If you receive
HTTP 409, read the current state and reconcile it with your draft before trying
again. If the response was lost, read the current state to check whether the
write landed. A scoped edit returns the stored series, with both segments
returned when it splits the series. Provider calendars reject event writes.
The app editor also excludes imported and stamped events and unsupported series.
