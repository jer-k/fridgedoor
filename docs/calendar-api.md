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
returned when it splits the series. Provider calendars reject these local event writes.
The app editor also excludes imported and stamped events and unsupported series.

## Publish a Google test appointment

The default is read-only, including existing Google links. The ordinary event
and ICS import routes still reject changes to Google, CalDAV and ICS calendars.
Migration 37 assigns IDs to older links and adds a nullable approval revision.
It grants no access. Each link can be approved independently, including
several links to different calendars on the same account.

On a private server with [protected administration](admin.md) and no test
pin, read `googleLinkId` and `googleAccountUpdatedAt` from the calendar.
Check the remote destination in `google.calendarId`. Send
`PUT /api/calendars/{calendarId}/google-writes` with HTTP Basic,
`X-Fridgedoor-Admin: 1`, and JSON
`{"linkId":"reviewed-link","accountUpdatedAt":"reviewed-revision","enabled":true}`.
Use `false` to revoke without contacting Google. The response is the updated
calendar. Each change rotates the link ID. A stale approval returns 409.
Read again before publishing. Reconnecting the account invalidates every
approval for it. Removing a link and recreating it starts read-only.
If protected administration is disabled, stored approvals are inactive.
Revoke them before changing server mode to prevent later reactivation.

The [synthetic harness](calendar-provider-testing.md) exercises both modes
without an account. The [read-only runner](calendar-private-verification.md)
and [supervised one-off runner](google-roundtrip.md) have distinct permissions.

For an isolated test installation the server accepts one
`FRIDGEDOOR_GOOGLE_WRITE_PIN` JSON object. The harness supplies it internally.
This setting takes precedence over all stored approvals and disables the
Settings controls. Remove it and restart before managing links in Settings.
This example uses placeholders.

```json
{
  "calendarId": "local-test-id",
  "linkId": "googleLinkId from the stored calendar",
  "accountId": "linked account ID",
  "accountUpdatedAt": "exact updatedAt from the linked account",
  "remoteId": "secondary-calendar@example.test"
}
```

A match adds `googleWrites: true` to the calendar read. This means the operator
selected that link. Before sending a change the server checks a fresh access
grant for `calendar.events`, requires owner or writer access to the exact secondary
calendar, and checks the current approval or pin again. A replacement
link, changed account revision or missing grant blocks publication. The pin grants the whole trusted
installation access through HTTP and MCP. It provides no per-person access
control. Never set it on a public instance, Preview or shared household.

Google [calendar list entries](https://developers.google.com/workspace/calendar/api/v3/reference/calendarList)
identify the signed-in user's own primary calendar. Another person's primary
can also appear with writer access. The calendar discovery response sets
`secondary` only when the entry is not primary and Google supplies `dataOwner`.
Fridgedoor discards that owner address. Missing evidence blocks both approval
and publishing, including on pinned links.

For a later supervised live trial, get explicit authorization first. Use a
separate isolated installation and dedicated test account with only synthetic
data and one reviewed secondary calendar. Obtain fresh consent for
[`calendar.events` and `calendar.calendarlist.readonly`](https://developers.google.com/workspace/calendar/api/auth).
Those scopes can reach beyond the selected calendar. A read-only grant is
insufficient. Review the account, calendar ID and role, keep polling off,
restrict API and MCP access, and review each change on the provider. Remove
the pin and restart after the trial. Keep credentials and backups private.

### HTTP and editor behavior

Select **Add to Google** for the intended destination, or open an appointment
and choose **Edit event**. Review the destination before saving or confirming
deletion. The local editor remains separate. Events with guests, locked
events, events without confirmed organizer ownership and special Google
event types are excluded. The provider may reject an event whose restrictions
aren't visible in the local copy.

- `POST /api/calendars/{calendarId}/google-events` takes `linkId`, a lowercase
  UUID v4 `requestId` allocated once per creation, and `event`.
- `PUT /api/calendars/{calendarId}/google-events/{uid}` takes `linkId`, the
  stored event `version` and `event`. Both writes return the refreshed
  stored event. The path UID comes from Fridgedoor's event read.
- `DELETE /api/calendars/{calendarId}/google-events/{uid}?linkId=…&version=…`
  returns 204 after the provider deletion has synced.

For a repeating event, supply `event.rrule` such as `{"freq":"WEEKLY"}`.
Creation supports DAILY, WEEKLY, MONTHLY and YEARLY without modifiers.
For an update, put the scope beside `version`. For a delete, use the same
fields in the query. A one-off must omit both fields.

- `scope=this` requires `recurrenceId`, the original all-day date
  (`2026-03-08`) or timed UTC start (`2026-03-08T16:00:00Z`), even after
  a move. Do not send an RRULE. The server resolves one instance from
  Google, verifies the original slot and parent, and uses that instance's
  ETag. Deleting one occurrence records a cancellation.
- `scope=series` omits `recurrenceId`. An omitted rule on an edit keeps
  the existing rule. An explicit new preset replaces it. The editor
  offers series edits for preset schedules without exceptions. A series
  with individual changes or cancellations cannot be edited or removed as
  a whole. The provider must report a single RRULE without additional
  dates or exclusions, including EXRULE. Before a whole-series edit or
  deletion, a separate unexpanded Google list by iCalUID must return
  only the reviewed master. This also catches exceptions that could not
  be imported on a previous refresh.

Before changing a series or instance the server refreshes its mirror and
checks the reviewed revision and provider records. A concurrent edit to the
target is checked again by Google. Google provides no atomic precondition
across the master and all instances. Avoid concurrent series and instance
changes on different devices. When a provider instance conflicts, the server
attempts a refresh before returning 409. If that read also fails, the local
copy can still be stale. Refresh successfully and review before retrying.

An example event follows. Give all-day appointments two `Date` values with
an exclusive end. Timed endpoints must use the same zone and unambiguous
local times. Omitted location and description clear those fields on edit.

```json
{
  "title": "Pottery class",
  "start": {
    "_tag": "ZonedDateTime",
    "value": "2026-03-08T13:30:00",
    "timeZone": "America/Los_Angeles"
  },
  "end": {
    "_tag": "ZonedDateTime",
    "value": "2026-03-08T14:30:00",
    "timeZone": "America/Los_Angeles"
  }
}
```

The server derives the Google event ID from the request ID and checks a
private fingerprint of the submitted fields on an insert collision. Edits
and deletes require the stored revision and a matching Google ETag, including
[If-Match on the write](https://developers.google.com/workspace/calendar/api/guides/version-resources).
Normal Google sync populates the mirror and updates connected browsers.

A 403 refuses the action. On 409, refresh and review the latest event.
HTTP 502 `GoogleWriteUnconfirmed` or a lost connection means the write may
have landed. Refresh and inspect the calendar. Keep the editor open to
retry the exact same create with its original ID and fields. A new draft
gets a new ID and could duplicate an earlier save.

A later rejection only describes that retry. It cannot rule out an earlier
save or deletion. If access fails, check Google Calendar or ask the calendar
owner to confirm the result. After access returns, retry in the same editor.
The original link and fields stay fixed. A replacement link cannot receive
the retry. If the event changed or disappeared, review it before acting again.
Never overwrite a peer's changes by retrying with a fresh version automatically.
