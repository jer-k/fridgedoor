# Household administration

Each installation serves one household. Open **Settings → Household administration**
or visit `/admin` from a personal device. The administrator can name the
household, set its [time zone](household-time-zone.md) and manage members and
[paired displays](display-pairing.md). From **Settings → Calendars**, a
signed-in administrator can also [allow or revoke publication](google-setup.md#allow-changes-on-a-secondary-calendar)
for individual Google calendars.
A member identifies someone on the board and has no login credentials.

## Guided setup

On a new board, **Tasks → Add household members** takes you to Settings.
On an installation with administration enabled, open **Household
administration → Guided setup**. Opening Tasks or Settings does not
request a sign-in. On a private installation, use a personal device.

Choose any step from the overview. Each form saves independently.

1. **Household name** shows the name from your last successful read or save.
   Use **Refresh access** here to check for another administrator's name change.
2. **Time zone** lets you keep each device’s local time, including on a
   new installation. You only need to save if you want to change the setting.
3. **Family members** lets you add people for chores and calendar ownership.
4. **Calendars** is optional. Create a local calendar or choose an
   [ICS feed provisioned by the operator](ics-subscriptions.md).
   Both forms start with the saved household time zone or this device's
   zone. For [Google](google-setup.md) and [CalDAV](caldav-setup.md),
   follow the operator guides to connect the account and link its calendars.
   Calendar management remains shared on the trusted network through
   Settings and the existing APIs.

The overview shows saved values and counts. If a read fails, retry it
before assuming the list is empty. Changes on another device do not
advance the guide. You can switch steps with drafts open. Save or discard
them before choosing **Finish and open Today**. This works with no
calendars and no shared time zone.

Leaving the page or reloading discards unsaved edits. Reopen **Guided
setup** to continue from the saved household data. There is no separate
setup record, required step or automatic redirect.

## Private installation

1. Keep the server and MCP on a trusted network. Use HTTPS for deployment,
   including on the LAN. Terminate TLS at a trusted proxy, preserve the
   original Host (including any port), Origin, Authorization and
   X-Fridgedoor-Admin headers, and keep the backend port private. Do not
   enable cross-origin access or log request headers.
2. Set `FRIDGEDOOR_ADMIN_EMAIL` and `FRIDGEDOOR_ADMIN_PASSWORD` in the server
   environment through a secret manager. Choose a unique password. The email
   serves as the exact, case-sensitive username and must have a nonempty
   part on either side of one @, with no spaces or colons. No email is sent.
   Keep both values out of frontend configuration, source control, URLs and
   command history. Restart the server after changes.
3. Open `/admin` and enter those credentials in the browser prompt. Canceling
   leaves the page locked. Use **Sign in again** to retry. Choose **Refresh
   access** to check the latest household name and permissions.

HTTP Basic sends reusable credentials. The browser can cache them and send
them again, including to other paths on this origin. Use a dedicated origin
and a private browser window on a personal device. Close all private windows
when finished. Navigating away does not sign you out. Avoid administrative
sign-in on a shared display. Rotate the server password and restart to
invalidate an old password.

| Server configuration                         | Administration   | Member and time zone writes         |
| -------------------------------------------- | ---------------- | ----------------------------------- |
| Both credentials absent                      | Disabled         | Open through Settings, HTTP and MCP |
| Both credentials valid                       | Browser sign-in  | Administrator only                  |
| One missing, either blank, or invalid email  | Unavailable      | Denied                              |
| Both absent and `FRIDGEDOOR_ADMIN_DEMO=true` | Open public demo | Open                                |

Credentials take precedence over demo mode. `FRIDGEDOOR_DEMO_DATA` controls
only sample data seeding. It grants no access. Public PR Previews use the
open demo flag and synthetic data. Never use either real credentials or
private data there. See [Worker deployment](cloudflare.md).

The optional [household photo library](household-photos.md) requires
protected administration on private Node. Its four management POSTs under
`/api/admin/photos/` require credentials and the deliberate-write header.
A paired browser needs a separate photo grant and local acceptance for
`/api/wall-photos/`. It never needs an administrator sign-in.

## What remains open

Anyone who can reach the server can load the app and read the members,
time zone and access mode. The shared change stream carries no credentials.
Approving a Google link gives **everyone with network access** to the household
API or its MCP tools permission to publish supported changes to that calendar.
Only the grant and revocation require administration. Removing an account
or replacing a link invalidates its grant. Revocation does not undo a write
already sent to Google.
Other existing household operations retain their previous access.
That includes reading and changing calendars and connections, chores and
completions, lists, meals, rewards and allowances, weather, timers, reminders
and display settings. Anyone with network access to [MCP](mcp.md) can use
its corresponding tools. Existing validation, version checks, device
permissions and feature flags still apply. This is why the installation
must remain private even when administration is enabled.

## HTTP contract

- `GET /api/admin/access` returns `mode`, one of `disabled`, `protected`,
  `misconfigured` or `demo`. Only protected private Node installs with the household
  library enabled also return `householdPhotos: true`. This installation
  flag carries no album, grant, pairing or media information. The response
  never challenges the browser and is not cached.
- `GET /api/admin` returns `{"name":null,"version":0}` before the first save.
  Only a protected read here challenges the browser with HTTP Basic.
- `PUT /api/admin` accepts a trimmed name of 1–100 characters and the last
  read version, for example `{"name":"Orchard","version":0}`. A change returns
  the new name and incremented version. Repeating that save with the same
  name and immediately preceding version returns the saved state. A stale
  competing edit returns 409. Refresh and review before saving again.
- `POST /api/members`, `PUT` or `DELETE /api/members/:memberId`, and
  `PUT /api/household/time-zone` require authorization in protected mode.
  Their existing payloads and concurrency rules are unchanged.
- `PUT /api/calendars/:calendarId/google-writes` requires protected mode,
  administrator credentials and the deliberate-write header. Disabled,
  demo and misconfigured installations cannot approve links. Settings
  requests the sign-in challenge only after **Confirm as admin**.
  See the [link and revision contract](calendar-api.md#publish-a-google-test-appointment).
- `/api/admin/displays` and its approval and unlink routes use administrator
  access. Their GET does not challenge. The display browser uses
  `/api/display-pairing/*` with a local proof and no administrator login.
  See the [pairing contract](display-pairing.md#access-and-http-contract).

Send `X-Fridgedoor-Admin: 1` on all protected mutations and on demo name
writes, as well as every display pairing and named display mutation. Browser requests must come from the same origin. The API does not
grant cross-origin preflights. Missing or incorrect credentials return
401 `AdminRequired`. Disabled administration, configuration errors and
rejected write intent return 403 `AdminForbidden`. Writes never challenge
the browser. Administration and pairing have no MCP tools and MCP never
forwards administrator credentials.
