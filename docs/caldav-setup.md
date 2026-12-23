# CalDAV setup

fridgedoor mirrors CalDAV events and recurring exceptions into a read-only
calendar. Use the CalDAV API to connect an account, discover its calendars
and link the collections you want. Updates made at the provider appear after
a refresh or the next poll, which defaults to five minutes.

## iCloud

1. Enable two-factor authentication for your Apple Account. Sign in at
   [account.apple.com](https://account.apple.com/), open **Sign-In and
   Security**, then generate an app-specific password under **App-Specific
   Passwords**. [Apple's instructions](https://support.apple.com/en-us/102654)
2. Connect with `kind: "icloud"`, your Apple Account email as `username`, and
   the app-specific password as `password`. The preset uses
   `https://caldav.icloud.com` and follows Apple's HTTPS partition redirects.
3. List the connected account's calendars and link the collections you want.
   A public iCloud calendar can also be linked as an ICS subscription.

## Generic servers

Connect with `kind: "generic"`, `baseUrl`, `username`, and `password`.
Use the provider's CalDAV credentials and an HTTPS endpoint when available.
If a generic server redirects to a different origin, supply the final
endpoint directly for authenticated requests.

| Provider  | Example endpoint and credentials                                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fastmail  | `https://caldav.fastmail.com/`, your full Fastmail email and a CalDAV-enabled app password. [Fastmail server settings](https://www.fastmail.help/hc/en-us/articles/1500000278342-Server-names-and-ports)                                                                       |
| Nextcloud | `https://cloud.example.com/remote.php/dav/`, your Nextcloud username and app password. Include the installation subpath if present. [Nextcloud service discovery](https://docs.nextcloud.com/server/stable/admin_manual/issues/general_troubleshooting.html#service-discovery) |
| Radicale  | `https://radicale.home:5232/` or the HTTPS URL of your reverse proxy, with the configured Radicale login. [Radicale client setup](https://radicale.org/v3.html)                                                                                                                |

The server blocks private-network destinations by default. For intentional
LAN and Tailscale connections, set `CALENDAR_ALLOWED_HOSTS` to a
comma-separated list of exact hostnames or IP CIDRs such as
`radicale.home,100.72.4.5/32`. The legacy
`CALENDAR_ICS_ALLOWED_HOSTS` alias is combined with it. Every redirect and
resolved socket address is checked.

The API keeps passwords write-only. The database stores them in
`fridgedoor_caldav_accounts`, so database backups contain the passwords.
Keep the server's API on your trusted household network.

## Connect and link through the API

Send `POST /api/caldav/accounts` with a JSON connection payload. Discovery
validates the credentials before saving and returns HTTP 422 with a safe
diagnostic if it fails. Connecting again with the same base URL and username
updates the password for the existing account. In Bash, this example
prompts for the password and sends it through standard input.

```bash
read -rp 'Apple Account email: ' caldav_username
read -rsp 'App-specific password: ' caldav_password
printf '\n'
printf '%s' "$caldav_password" |
  jq -Rs --arg username "$caldav_username" '{kind:"icloud", $username, password:.}' |
  curl -fsS http://localhost:3000/api/caldav/accounts \
    -H 'Content-Type: application/json' --data-binary @-
unset caldav_password
```

Use `GET /api/caldav/accounts` to list your accounts and
`GET /api/caldav/accounts/:accountId/calendars` to get the calendar hrefs.
Copy the desired href and account ID into a `POST /api/calendars` request.

```json
{
  "source": "caldav",
  "ownerId": null,
  "value": {
    "id": "family",
    "name": "Family",
    "colour": "#4466cc",
    "timeZone": "America/Los_Angeles"
  },
  "caldav": {
    "accountId": "<account ID>",
    "href": "<href from discovery>"
  }
}
```

The server saves the calendar after a successful initial sync. Optional
`enabled` and `pollIntervalSeconds` fields control automatic polling. Set
`CALENDAR_CALDAV_POLL_INTERVAL_SECONDS` to change the server default from
300 seconds. `POST /api/calendars/:calendarId/refresh` runs a sync immediately,
including for disabled calendars. `DELETE /api/caldav/accounts/:accountId`
removes the credentials and stops polling for the account's calendars.
Their imported snapshots remain readable.

## Manual check

1. Add an event and a recurring event with a moved occurrence at the
   provider. Connect the account and check that discovery lists the calendar.
2. Link it and confirm that both events and the moved occurrence appear in
   fridgedoor. Check the calendar response for `sync.lastSyncAt`.
3. Change one event and delete another at the provider. Refresh and verify
   the changes. Refresh again and verify that calendar and event versions
   are unchanged.
4. Try importing an ICS file into the CalDAV calendar and check for
   `403 ReadOnlyCalendar`. Disconnect the account to stop polling.

## Local interoperability test

Run the optional Radicale suite from the repository root with Node, pnpm
and Python 3 installed. It uses a new local server and an in-memory SQLite
household for each case. It needs no provider account or running Fridgedoor
instance. The regular Playwright matrix has no Python dependency.

```sh
(
  set -eu
  venv=$(mktemp -d)
  trap 'rm -rf "$venv"' EXIT
  python3 -m venv "$venv"
  "$venv/bin/python" -m pip install 'Radicale==3.9.4'
  pnpm exec playwright install chromium webkit
  pnpm --filter @fridgedoor/web build
  PATH="$venv/bin:$PATH" pnpm test:e2e --config e2e/radicale --workers=2
)
```

Radicale and the Node app listen on separate ephemeral loopback ports.
The test creates a calendar through DAV, links it through the household
API and checks Agenda without reloading. An edit moves the event from
the first 1:10 AM to the second 1:10 AM in Los Angeles on November 1, 2026. The test compares the UTC instants, checks an unchanged refresh,
then verifies deletion on the server, in the mirror and in Agenda.
It also checks that Radicale rejects an edit and a deletion with the
old ETag. Only the test client writes to Radicale. Fridgedoor still
treats the linked calendar as read-only.
