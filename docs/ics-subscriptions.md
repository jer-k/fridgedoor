# Recover an existing ICS subscription

In **Settings → Calendars**, an ICS subscription shows its current sync status
and the last successful sync in your device’s time zone. **Refresh now** makes
one server-side attempt using the saved feed address. A failure keeps the saved
events available for everyday use. When the feed is reachable again, choose
**Refresh now** to recover. A manual refresh also works when automatic sync is
paused and leaves the subscription paused.

**Change owner** assigns the subscription to a household member or **No owner**.
This updates how the calendar appears in person filters. If another device or
a refresh changes the calendar while the form is open, review the current
version before saving your selection.

## HTTP contract

These operations are defined by `FridgedoorApi` in
[`packages/domain/src/api.ts`](../packages/domain/src/api.ts).

| Request                                                      | Result for an ICS subscription                                                                                                                                                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/calendars` or `GET /api/calendars/:calendarId`     | Returns `source: "ics"`, `ownerId`, `version`, calendar metadata in `value`, and `sync`.                                                                                                                                                    |
| `POST /api/calendars/:calendarId/refresh` with an empty body | Returns `200` with the current calendar after a successful check. The server also accepts a provider `304` when it sent a validator.                                                                                                        |
| `PUT /api/calendars/:calendarId`                             | Returns `200` with the updated calendar. Send `source: "ics"`, `value` and `version` from the reviewed calendar, and the desired `ownerId`. Omit `url`, `enabled` and `pollIntervalSeconds` to preserve the existing subscription settings. |

`sync.enabled` and `sync.pollIntervalSeconds` describe automatic polling.
`sync.lastSyncAt` is the last successful check as a UTC timestamp, including
an unchanged result. `sync.lastError` is a safe diagnostic or `null`.
`sync.nextAttemptAt` is the scheduled UTC timestamp, including failure backoff,
or `null` when polling is paused.

Use a household member ID from `GET /api/members` or send `ownerId: null`.
The owner write makes no feed request and leaves feed data and sync status
intact. A stale `version` returns `409 Conflict`. Fetch the latest calendar
and review it before trying again. An unknown calendar or owner returns
`404 NotFound`. Refresh returns `400 InvalidCalendarRequest` for a local
calendar and `422 SubscriptionFeedError` if the feed cannot be reached,
accepted or parsed. After `422`, `GET` returns the updated error status. The
last successful timestamp, events and revision remain available. Healthy
unchanged checks leave calendar and event revisions intact.

The server removes copied feed and redirect addresses from preserved ICS
metadata. The filter recognizes links inside other links, HTML ampersand
entities, JSON escapes for slashes and ampersands, and mixed literal and
percent-encoded separators through two encoding layers.
It matches the same host and complete path across HTTP, HTTPS and webcal links
and includes every parameter from the original feed address. Parameter order
and extra parameters are allowed. A bare redirect origin matches only its root
without a query or fragment, so links to other pages on that host remain
available. When event data contains a matching address, refresh returns
`422` with the message “Feed events contain the subscription address” and
keeps the previously synced events. This can include a link to the same
calendar path with added display options. Use a separate public event link
in the source calendar.

Clients can listen to `GET /api/changes` and refetch after `changed`. Content
updates, owner writes, manual checks and changes in sync health can all affect
the settings view. Routine scheduled checks with unchanged content and health
do not publish a change.

## Handling an address copied into an older snapshot

If an older snapshot exposed a private feed address, restrict access to the
affected deployment and revoke or rotate that address at the provider. Review
prior exports, logs and backups as potentially sensitive. Avoid copying the
address into tickets or chat.

Remove the old address from event fields and metadata at the provider. From
the private deployment, use a versioned `PUT` with the replacement `url` to
apply a full snapshot from the new address. A successful refresh can reuse the
stored snapshot when the provider returns `304`, so verify the replacement
through a private read or export before restoring access. If you cannot get a
clean replacement, keep the affected data private or remove the subscription
through the versioned calendar API. Preserve event and recurrence IDs when
correcting the source.

## Private deployment setup

The calendar API accepts the feed address on creation as the write-only `url`
field. Keep it on the server side and treat the database and its backups as
secrets. Keep request bodies and SQL bind parameters out of deployment logs.
Refresh, reads and owner updates use the calendar ID. Guided URL entry
requires a private deployment boundary because the API is unauthenticated and
the stock hosted Workers and previews are public. Use demo data there.

Node checks feed destinations on every hop and supports an explicit
`CALENDAR_ALLOWED_HOSTS` allowlist for household LAN or Tailscale feeds. The
Cloudflare runtime uses public fetch networking. Its deployment needs a feed
reachable from that runtime. See [Cloudflare setup](cloudflare.md).
