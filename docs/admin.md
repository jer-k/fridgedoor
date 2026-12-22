# Household administration

Each installation serves one household. Open **Settings → Household administration**
or visit `/admin` from a personal device. The administrator can name the
household, set its [time zone](household-time-zone.md) and manage members.
A member identifies someone on the board and has no login credentials.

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

## What remains open

Anyone who can reach the server can load the app and read the members,
time zone and access mode. The shared change stream carries no credentials.
All other existing household operations retain their previous access.
That includes reading and changing calendars and connections, chores and
completions, lists, meals, rewards and allowances, weather, timers, reminders
and display settings. Anyone with network access to [MCP](mcp.md) can use
its corresponding tools. Existing validation, version checks, device
permissions and feature flags still apply. This is why the installation
must remain private even when administration is enabled.

## HTTP contract

- `GET /api/admin/access` returns only `mode`, one of `disabled`, `protected`,
  `misconfigured` or `demo`. This is safe to call from ordinary screens.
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

Send `X-Fridgedoor-Admin: 1` on all protected mutations and on demo name
writes. Browser requests must come from the same origin. The API does not
grant cross-origin preflights. Missing or incorrect credentials return
401 `AdminRequired`. Disabled administration, configuration errors and
rejected write intent return 403 `AdminForbidden`. Writes never challenge
the browser. The three admin operations have no MCP tools and MCP never
forwards administrator credentials.
