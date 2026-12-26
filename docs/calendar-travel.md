# Calendar travel API

A household can save a travel duration for a timed event on a local, ICS,
Google, or CalDAV calendar. The setting belongs to the household database. The
API uses the duration the caller supplies and makes zero routing or provider
requests for travel reads and writes. Calendar exports omit travel settings.

Open a timed event in Calendar and enter or clear its travel minutes in the
event details. The value applies to all occurrences of that event on that
calendar and is shared across the household. If the event or its travel time
changes while you edit, Calendar keeps your draft and asks you to review the
latest version before saving again. An unconfirmed save can retry the same
conditional request.

Today shows the earliest upcoming departure for the selected member filter
on the current date in the [household time zone](household-time-zone.md)
or the device’s zone if unset. An early event tomorrow can have a departure
today. The wall display keeps the next event and the next departure visible
as separate items when they refer to different events.

| HTTP request                                        | `FridgedoorApi` typed client method     |
| --------------------------------------------------- | --------------------------------------- |
| `GET /api/calendars/:calendarId/events/:uid/travel` | `events.getTravel({ params })`          |
| `PUT /api/calendars/:calendarId/events/:uid/travel` | `events.setTravel({ params, payload })` |
| `GET /api/departures`                               | `events.departures({ query })`          |

## Set or clear travel minutes

Travel applies to the entire series identified by calendar ID and event UID.
Use the UID from `occurrence.uid` and the calendar ID from
`occurrence.event.calendarId`. Percent-encode each path parameter as a single
segment. When a series splits, its original UID keeps the setting and any new
UID starts unset.

`GET` returns `travelMinutes`, the overlay’s `version`, and the current
`eventVersion`. An event that has never had travel configured returns `null`
for both `travelMinutes` and `version`. Send both versions back in `PUT` with
the desired duration. Durations are integers from 1 to 1,440 elapsed minutes.
Send `travelMinutes: null` to clear the setting. Each state change returns a
fresh overlay version, including a clear. The calendar and event keep their
own versions.

```http
PUT /api/calendars/home/events/appointment/travel
Content-Type: application/json

{"travelMinutes":45,"version":null,"eventVersion":"<version from GET>"}
```

An exact retry of the last effective write returns the saved result while the
event version still matches. Sending the current versions and current value
also returns the saved result. A stale token returns `409 Conflict`. Refetch
the setting and review the event before overwriting anything. A missing event
returns `404 NotFound`. Malformed requests and new durations for all-day or
cancelled series return `400`. Existing settings can be cleared after an event
becomes all-day or cancelled.

Edits and provider refreshes that retain the UID keep the setting. An all-day
or cancelled occurrence contributes zero departures. Deleting an event or its
calendar removes the setting, including removal by an authoritative provider
sync. Recreating the same identity starts unset.

## Read departures

`GET /api/departures` takes the same `from`, `to`, `timeZone`, and optional
`calendars` and `members` query fields as `GET /api/occurrences`. Use ISO
instants with offsets for `from` and `to`. For a calendar day, pass the display
zone and the instants of that day’s midnight and the next local midnight. The
optional filters intersect and match the same calendar IDs and owners as the
occurrence query.

Each result contains `eventVersion`, `travelVersion`, `departureInstant`,
`travelMinutes`, and the corresponding
timed `occurrence`, with its existing ID and recurrence identity. Results are
sorted by departure instant and include departures in `[from, to)`. They can
include an early event whose actual start falls after the end of the queried
day. The server subtracts elapsed minutes from the occurrence’s resolved start
instant, including for moved instances and across daylight-saving transitions.
Floating starts resolve in the supplied read zone. Cancelled instances are
excluded. The calendar expansion limit applies to the search window, which
extends past `to` by up to 24 elapsed hours.

Subscribe to `GET /api/changes` and refetch departures after `ready` or
`changed`. Committed travel changes emit `changed`. Retries and unchanged
settings leave the stream silent. Existing event edits, removals and provider
syncs continue to use the same stream.

## Allow event reminders during quiet hours

In the event details, use **Show during quiet hours**. The setting covers
both upcoming and time-to-leave reminders for the whole series on that
calendar, including read-only calendars. Display settings still determine
which reminder types are enabled.

Read or write `/api/calendars/:calendarId/events/:uid/reminder-exception`
with GET or PUT. Both return `{ allowed, version, eventVersion }`. The
default is `allowed: false` and `version: null`. Send the observed versions
with the desired boolean. Travel and departure preparation keep their own
revisions. As with travel, matching retries return the saved result.
Conflicting revisions return 409. A new exception requires an active timed
series. Clear it with `allowed: false` even after cancellation or conversion
to all-day.

The original UID keeps its setting after a split. Deletion or provider removal
clears it. Exports omit the setting, and committed changes send a household
change signal. The typed methods are `events.getReminderException` and
`events.setReminderException`.
