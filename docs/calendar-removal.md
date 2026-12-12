# Calendar event removal

On Calendar, open the event’s details and choose **Edit event**. The removal
buttons act on the saved event or occurrence shown in the confirmation.
**Back to edit** keeps the current draft.

- **Delete event** permanently removes a local one-off.
- **Cancel this occurrence** hides the selected occurrence and retains its original
  recurrence key and any individual edit. Other occurrences stay on Calendar.
- **Delete entire series** permanently removes all past and future occurrences in
  one eligible series, including its saved exceptions. The confirmation shows
  the saved series title and separate counts for individually edited and
  cancelled occurrences. A cancelled occurrence that retains an earlier edit
  counts once, as a cancellation.

The editor stays open with your draft if removal fails. If the event changed on
another device, copy any draft changes you want to keep, then reopen the current
event and review it before confirming again.

## Direct API use

Use the typed `events.removeLocal` operation in `FridgedoorApi`, or send JSON to
`POST /api/calendars/{calendarId}/events/{uid}/remove`. First read the master
and exceptions from `GET /api/calendars/{calendarId}/events/{uid}`. Use that
response’s opaque event `version` for the confirmation. The calendar version is
for calendar writes.

| Intent                  | Example JSON body                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| Delete a one-off        | `{"scope":"one-off","version":"observed-event-version"}`                                                        |
| Cancel one occurrence   | `{"scope":"occurrence","version":"observed-event-version","recurrenceId":{"_tag":"Date","value":"2026-12-12"}}` |
| Delete an entire series | `{"scope":"series","version":"observed-event-version","reviewedExceptionCount":2}`                              |

For cancellation, copy the selected occurrence’s `recurrenceId` from
`GET /api/occurrences`, including its time tag and zone where present. A moved
occurrence’s displayed start can be a different valid slot in the same series.
Sending that start could cancel that other slot. Include a recurrence ID only
with `scope: "occurrence"`.

For whole-series removal, present the saved title, all past and future
occurrences, and the counts of edited and cancelled exceptions for review.
Send the length of the reviewed `value.overrides` array as
`reviewedExceptionCount`, including zero for an empty array. Count overrides
with `cancelled: true` or `patch.status: "cancelled"` as cancelled, even if
they retain a patch. Count the remaining overrides as edited.

A committed removal returns `204`. The operation returns `409 Conflict` when
the stored event version differs, `404 NotFound` when the calendar or event has
disappeared, and `403 ReadOnlyCalendar` for an external calendar.
`400 InvalidCalendarRequest` covers ineligible targets and a count that
differs from the saved series. A missing count also returns `400`. A stale
version returns `409` even when the exception count has stayed the same.
Eligibility follows the local editor’s checks for source, stamps, provider
metadata and recurrence. Repeating events must have an app-format UID and use
one of the frequency-only daily, weekly, monthly or yearly presets. The app
UID is a naming convention and the provenance checks apply independently.
Use `events.removeLocal` for Calendar clients and future MCP integrations
that need these checks. The generic event management endpoints use their
existing series editing contract and calendar-source and version checks.

### If a response is lost

Read the same event URL again before issuing a new request.

- For one-off or whole-series deletion, `404` confirms that the event is
  absent. It does not identify which client removed it.
- For one-occurrence cancellation, look for `cancelled: true` on the
  override with the same original recurrence key. The series itself should
  still exist. Query windows can omit moved occurrences, so use the stored
  exception set to verify cancellation.
- If the original version is still current, retry with the same scope,
  version, and recurrence ID or reviewed exception count where applicable.
  If the version changed and the removal is unconfirmed, review the current
  event and confirm again before submitting a new version.

The editor reconciles an ambiguous write with the same read. It checks for the
requested end state and keeps the draft open when it cannot confirm that state.
