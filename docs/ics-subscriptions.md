# Set up and recover ICS subscriptions

In **Settings → Calendars**, choose **Add ICS subscription** when the server
has provisioned feeds. Choose a feed by label and select a household member or
**No owner**. Event times without a zone use the selection in this form.
It starts with the household time zone, or this device’s zone when none is set. Review your choices and select
**Subscribe** to download the first snapshot.

If the server’s reply is interrupted, **Retry subscription** sends the same
choices. If a calendar already uses the feed, review it in the calendar list.
Use **Change owner** there to change its assignment. If a feed disappears
while you’re setting it up, refresh the choices or select another feed.

## Recover an existing subscription

In **Settings → Calendars**, an ICS subscription shows its current sync status
and the last successful sync in the household time zone, or this device’s
zone when none is set. **Refresh now** makes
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

`sync.enabled` and `sync.pollIntervalSeconds` describe the saved polling settings.
`sync.lastSyncAt` is the last successful check as a UTC timestamp, including
an unchanged result. `sync.lastError` is a safe diagnostic or `null`.
`sync.nextAttemptAt` is the scheduled UTC timestamp, including failure backoff,
or `null` when polling is paused or a private alias is unavailable.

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
through a private read or export before restoring access. For a provisioned
alias, rotate the address in Node configuration and refresh after restarting.
Alias refreshes fetch a full snapshot. If you cannot get a
clean replacement, keep the affected data private or remove the subscription
through the versioned calendar API. Preserve event and recurrence IDs when
correcting the source.

## Private deployment setup

The calendar API accepts the feed address on creation as the write-only `url`
field for raw subscriptions. Keep those addresses on the server side and
treat databases and backups containing raw subscriptions as secrets. Keep
request bodies and SQL bind parameters out of deployment logs. Refresh, reads
and owner updates use the calendar ID.

Node checks feed destinations on every hop and supports an explicit
`CALENDAR_ALLOWED_HOSTS` allowlist for household LAN or Tailscale feeds. The
Cloudflare runtime uses public fetch networking. Its deployment needs a feed
reachable from that runtime. See [Cloudflare setup](cloudflare.md).

### Provision a private feed alias on Node

Use a trusted household network and a private, non-demo Node deployment.
The feed API is unauthenticated. Anyone who can reach it can list the provisioned
labels, subscribe to those feeds, and read the synced calendar data.

Set `FRIDGEDOOR_PRIVATE_ICS_ALIASES_ENABLED=true` and supply the JSON array
`FRIDGEDOOR_PRIVATE_ICS_ALIASES` through the server's secret environment.
For example, a synthetic configuration could contain the following entry.

```json
[
  {
    "id": "a8a8ebc0-9c9f-46c4-8ca4-c2a3c834023a",
    "label": "Family Calendar",
    "url": "webcal://calendar.example.test/private/synthetic-feed.ics"
  }
]
```

Generate a random lowercase UUID v4 once for each alias and keep it with the
configuration. Use a curated label of 1–60 ASCII letters, digits, spaces or
hyphens that starts and ends with a letter or digit. Treat the label as
household-visible. Keep provider account identifiers and secrets in the URL
field. The registry accepts up to 100 entries with distinct IDs. Feed
addresses accept HTTP, HTTPS and webcal, subject to the existing destination
policy on each request and redirect. URL user information is rejected.

Optional `secretTokens` entries let the operator identify credentials from
custom feed URL formats that might be copied into feed data on their own.
Supply up to 16 literal tokens in the same secret configuration. Each may
contain 1–256 printable ASCII characters with no spaces.
Declare custom path credentials here so the server can protect them when
copied separately from the full address. Choose distinct tokens because a
short explicit token can match ordinary event text and cause the snapshot to
be rejected. The server also recognizes Google private feed keys, iCloud
published feed keys and token-like values in credential query fields.
Ordinary path segments such as `calendar`, `published` and `basic.ics` remain
valid event text.

Restart Node after configuration changes. Invalid enabled configuration
disables the entire alias catalog and writes a generic startup warning.
Aliases are disabled by default and in demo mode, CI, tests and all
Cloudflare deployments. The catalog is empty in those environments, and a
direct subscribe request returns `404`.

Use a database whose provisioning history you know. The initialization
marker is recorded on first startup for both seeded and unseeded databases.
It cannot identify a previously seeded database after demo mode is turned off.

| Request                                           | Result                                                                                                                                                                                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/ics-feed-aliases`                       | Returns `200` with an array of `{id, label}` entries. It makes no feed requests.                                                                                                                                                                       |
| `PUT /api/ics-feed-aliases/:aliasId/subscription` | Send `{ "ownerId": null }` or a household member ID. Optionally include an IANA `timeZone` for floating times. The default is `UTC`. The server fetches and validates the first snapshot, saves the subscription, and returns `200` with the calendar. |

Each alias has one stable calendar ID. A retry with the same initial owner
and time zone returns the current calendar without updating it, fetching the
feed or emitting another change. A different initial request or a calendar
already occupying that ID returns `409 Conflict`. Edit the owner and polling
settings through the ordinary versioned calendar endpoint. An unknown
alias or owner returns `404`. An unreachable, blocked or invalid feed
returns `422` and leaves no partial subscription. On a successful creation,
clients can refetch calendars after the usual `/api/changes` signal.

Rotate a feed address by replacing its URL in the secret configuration and
keeping its alias ID. After restart, the next scheduled or manual refresh
uses the new address. The calendar ID, owner and polling settings are
preserved. A failure retains the previously synced events. Renaming the
configured label changes the catalog label. Edit the calendar's display name
through the ordinary calendar endpoint.

Removing an alias from the configuration or disabling the feature suspends
its polling after restart. The existing calendar remains readable and
deletable. Calendar reads show the alias as unavailable and report no
scheduled attempt. A manual refresh returns the same diagnostic. Reinstating
the same alias ID clears that diagnostic and resumes configured polling at
the saved schedule. Deleting the
calendar removes its downloaded data and subscription. A provisioned alias
can be subscribed to again with the same calendar ID. Remove the alias from
configuration as well if it should no longer be available.

Alias subscriptions store an opaque reference and the imported calendar
data in the database. They resolve the address from Node configuration on
each refresh and fetch full snapshots without storing provider HTTP
validators. The server filters feed address references from preserved ICS
metadata, including whole relative paths, host and path references without
a scheme, and redirects. The server recognizes the required query parameters
even if they are reordered or accompanied by extra parameters. For private
feeds, the server checks both interpretations of a raw plus sign in the query,
as a space (`%20`) and as a literal plus (`%2B`). A snapshot is rejected if a
protected reference or credential token is found in event data.
Keep the secret environment and any previous configuration backups private.
