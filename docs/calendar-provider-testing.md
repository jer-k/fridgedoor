# Credential-free calendar provider tests

From the repository root, install Chromium and WebKit if needed, build the
web app, and run the calendar suite on SQLite.

```sh
pnpm exec playwright install chromium webkit
pnpm --filter @fridgedoor/web build
E2E_SUITE=calendar pnpm test:e2e --workers=1
```

The standalone suite exercises the four configured viewports in each
engine. For a shorter run, add `--project 'chromium / phone portrait'`
or `--project 'webkit / wall display'`. Use
`E2E_SUITE=calendar pnpm verify --workers=1` to also run the repo checks
and build. The SQLite app matrix includes the three read-only provider flows and Google publication cases.
The private verification cases run only in the standalone suite. When `TEST_DATABASE_URL` is set, the Node app suite excludes provider
fixtures. Run them on Postgres through the standalone suite below. The reports label each
provider fixture with its database.

## Disposable Postgres

With PostgreSQL 18's `initdb` and `pg_ctl` on PATH, run this from the repo
root after building the app. Use a free local port in place of `55482`
if it is occupied. The cluster listens only on IPv4 loopback and is removed
when the command finishes.

```sh
(
  set -eu
  calendar_pg_dir=$(mktemp -d /tmp/fridgedoor-calendar-pg.XXXXXX)
  trap 'pg_ctl -D "$calendar_pg_dir/data" -m fast -w stop >/dev/null 2>&1 || true
        rm -rf "$calendar_pg_dir"' EXIT
  calendar_pg_port=55482
  initdb -D "$calendar_pg_dir/data" -U fridgedoor_calendar_test --auth=trust
  pg_ctl -D "$calendar_pg_dir/data" -l "$calendar_pg_dir/postgres.log" \
    -o "-h 127.0.0.1 -p $calendar_pg_port -k $calendar_pg_dir" -w start
  CALENDAR_HARNESS_POSTGRES_PORT="$calendar_pg_port" E2E_SUITE=calendar \
    pnpm test:e2e --workers=1
)
```

The harness uses the fixed test role, the `postgres` database and a new
schema per test. It drops the schema after stopping the household. Use
only a cluster created for this run. The harness does not read
`TEST_DATABASE_URL` for its database connection.

## What the suite exercises

- Google Calendar uses a synthetic refresh token and exercises account
  connection, discovery and paged sync. Recovery forces an expired access
  token and sync cursor.
- iCloud CalDAV uses a synthetic app-specific password and exercises
  discovery through the iCloud partition redirect, paged collection sync
  and recovery from an expired DAV sync token.
- ICS links a fixture URL and exercises authoritative snapshots and HTTP
  validators. The test verifies that both unchanged refreshes send the
  previous ETag in `If-None-Match`.

Each provider exercises initial import, creation, revision and deletion
at the provider, plus a moved and a cancelled occurrence across the Los
Angeles spring time change. The tests check the stored series and resolved
instants through HTTP, compare revisions after two unchanged refreshes,
and verify that adding, editing and deleting events and importing ICS are
rejected with HTTP 403. The first good snapshot survives a failed sync.
A natural poll discovers a new event after the test closes and rebuilds
the household against the same database.

Two independent browser contexts connect to the real household change
stream and observe successive updates on the Calendar Agenda screen
without reloading. A read-only event opens with no edit action.
The household runs the real Node API and scheduler on an ephemeral
loopback port. Provider requests terminate in existing in-memory test
transports and never go over the network. The child receives only the test
mode, fixture selection and disposable database location. Provider
controls use private IPC. The standalone suite starts no Vite or
Cloudflare servers.

The manual Google publication tests use synthetic secondary calendars with polling
off. One case exercises protected Settings approval for two links, verifies a
specific destination when both names match, checks series edits and single
occurrences on a peer, and revokes both links in turn while drafts are open.
Closing each draft returns focus to the remaining action or the page heading. An HTTP case moves and cancels
individual slots, races remote edits, rejects unsafe whole-series changes and
checks both exceptions after restart. For isolated single-link tests the harness injects an exact [write pin](calendar-api.md#publish-a-google-test-appointment)
through private IPC when rebuilding the app. The existing private read-only
runner never receives it. To run just these cases after a build, use
`E2E_SUITE=calendar pnpm test:e2e e2e/web/calendar-providers.spec.ts -g 'Google writes' --workers=1`.

The tests compare remote commits, stored events and Agenda across a restart,
lost insert, edit and delete replies, a failed post-write list, stale versions, and provider
edits made between the event read and conditional update or delete. They also
check denied destinations and roles, missing organizer or write consent, and a nonexistent
spring-forward time. Two browsers verify the original request survives a
retry and only one event appears. The fake Google transport survives a
household restart within the same test.

This suite covers Node sync, the built web UI, and a restart of
the household app and scheduler within the isolated test process. Live
provider authorization, generic CalDAV interoperability, Cloudflare
alarms, writes to real providers and native iOS are outside this coverage.

The standalone suite also rehearses the [read-only jobs](calendar-private-verification.md)
and [Google round trip](google-roundtrip.md) with local fakes. The round trip
drags an event in Day and Week at 1180×900, checks Cancel and Undo, then
changes its duration directly at the provider and verifies Agenda and cleanup.
The separate keyboard cases resize one appointment and a single recurring
occurrence at each project’s configured size.
The [calendar verification skill](../.agents/skills/verify-calendar/SKILL.md)
describes the bounded models and replay tests that run with the repository
checks.

A separate Google case enables a one-second synthetic polling interval,
restarts the household and changes the fake provider after Agenda opens.
It checks that the change arrives without a manual refresh or a provider
write. The disposable series trials exercise independent Google readback,
both kinds of dates, stale revisions and conditional cleanup with polling
off. Lost responses and deliberate competing writes at cleanup are local
fault injections only.

The iCloud fixture still exercises inbound reads only. Its simulated
discovery, recurrence, deletion and retry behavior cannot establish
compatibility with an independent CalDAV server, Apple's authentication
or real server scheduling. No live Apple credentials, CalDAV writes or
native client checks are part of this suite.
