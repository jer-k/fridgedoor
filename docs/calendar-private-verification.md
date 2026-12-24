# Private Google and iCloud verification

Use this when an operator has already linked a dedicated Google or iCloud
test calendar to a private Fridgedoor SQLite installation. The two jobs
check inbound sync. Each refresh can change the **local** event cache,
revisions and sync metadata. Neither job edits events at the provider,
discovers remote collections, links an account or signs anyone in.

For an explicitly approved disposable Google write, see the separate
[Google round-trip check](google-roundtrip.md).

## Try it without an account

Run the [calendar provider suite](calendar-provider-testing.md) from a
development checkout with Node 26, pnpm 12 and Playwright's Chromium
and WebKit installed.

```sh
E2E_SUITE=calendar pnpm verify --workers=1
```

The tests link fictional calendars through the existing fake transports,
then reopen the same database under the private server's restrictions.
They supply temporary pins. They do not need access to the operator's
files or a public Preview. No service or CI secret is needed. After
building the web app, run only the private runner checks with
`E2E_SUITE=calendar pnpm test:e2e e2e/calendar-verification --workers=1`.

## Operator preparation

1. Use a separate private VM with two restricted OS users, one for the
   app and one for running jobs. Allow only the app to reach the required
   providers. Deny network access outside loopback for the job and
   browser. Keep other users and processes off the host. Do not forward
   the port, publish it through a proxy, register it in MCP, or run this
   in CI or on a Preview. Verify the listener from inside the VM and
   confirm it is unreachable from outside.
2. Use a separate test account and an unshared secondary calendar at each
   provider. A human creates one timed fictional event with a unique
   title on each test calendar. Use no guests or personal details. Pick
   a day with one occurrence of that UID. Use the calendar's time zone
   for the household or leave the household zone unset. Record the
   expected title and instant independently of the imported result.
3. In a separately secured setup session, provision only those calendars
   using [Google setup](google-setup.md) or [CalDAV setup](caldav-setup.md)
   with the iCloud preset. Use the default calendar table prefix. The
   normal Node entry point can listen on all interfaces, so isolate
   setup at the OS or VM network boundary. Only the operator handles
   consent, account records and app passwords. Google consent can grant
   more access than this read-only check uses.
4. Record the pins privately, stop the setup server and take an encrypted
   backup. Give the app user exclusive access to the database, its parent
   directory, journal, WAL, shared memory and backups. These can contain
   credentials. Use a private directory and a regular SQLite file owned
   by the app user with mode 0600 and no other links. Startup can apply normal migrations. Never run another
   server or edit the database during a job. Manual refresh addresses a
   local calendar ID and has no atomic account-version precondition.
5. Install one approved release for both processes. On an isolated build
   machine, use a reviewed full commit SHA from the operator's approval
   record and a new empty directory. Exclude credentials from the build.

```sh
set -eu
release=$(mktemp -d)
git archive --format=tar "$approved_sha" -o "$release/source.tar"
tar -xf "$release/source.tar" -C "$release"
rm "$release/source.tar"
cd "$release"
test "$(cat apps/server/test/calendar-verification/revision.txt)" = "$approved_sha"
pnpm install --frozen-lockfile
pnpm --filter @fridgedoor/web build
```

Git substitutes the archived commit in the revision file. A branch
checkout or a tree archive without a commit leaves the placeholder
unresolved. Do not hand-edit the file. Install the release, dependencies
and built assets read-only on the target platform. Install the matching
Chromium build for the job user's home in advance. The marker and HTTP
header detect a mistaken release. They cannot authenticate an untrusted
server, detect tampered files or replace isolation of the host.

## Pin the job

As the job user, provision the fixed directory
`/var/lib/fridgedoor-calendar-verification` with mode 0700 and its
`config.json` with mode 0600. Both must belong to that user. Use a
regular file, no links. The maximum file size is 8 KiB. Keep it outside
the repository, terminal history and logs. A single job is enough.
The following values are fictional.

```json
{
  "origin": "http://127.0.0.1:32181",
  "approvedBuild": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "jobs": {
    "verify-google": {
      "calendarId": "practice-google",
      "accountId": "11111111-1111-4111-8111-111111111111",
      "accountUpdatedAt": "2026-02-01T12:00:00.000Z",
      "remoteId": "practice@example.test",
      "occurrence": {
        "uid": "practice-google-1",
        "title": "Sunday rehearsal",
        "startInstant": "2026-03-08T17:00:00Z",
        "timeZone": "America/Los_Angeles"
      }
    },
    "verify-icloud": {
      "calendarId": "practice-icloud",
      "accountId": "22222222-2222-4222-8222-222222222222",
      "accountUpdatedAt": "2026-02-01T13:00:00.000Z",
      "remoteId": "https://p07-caldav.icloud.com/home/practice/",
      "occurrence": {
        "uid": "practice-icloud-1",
        "title": "Garden delivery",
        "startInstant": "2026-03-08T18:30:00Z",
        "timeZone": "America/Los_Angeles"
      }
    }
  }
}
```

- Get `approvedBuild` from the independent release approval. Use the
  exact IPv4 loopback origin and port, without a slash or a path.
- From the private setup records, use the local calendar's `value.id`,
  the linked account's local ID and the exact account record's
  `updatedAt`. Check the actual account privately. A reconnection can
  keep its ID and change the timestamp.
- For Google, copy the exact remote calendar ID from
  `google.calendarId`. For iCloud, use the exact absolute HTTPS
  collection `caldav.href`, including the partition and trailing slash
  when present. Do not put a password, token or feed URL in this file.
- Use the stored series UID and the intended start instant in UTC to
  whole seconds. Use a unique short title and the calendar's exact IANA
  zone. The job checks a local midnight-to-midnight window. Local IDs
  and UIDs must start with an ASCII letter, digit, underscore or `@`.
  They may also contain spaces, periods, plus signs, colons and hyphens
  after that, up to 256 characters in total. Use a title of at most 128
  characters with no control characters.

## Run privately

The app supervisor starts the following fixed command from the approved
release. Supply `PORT` and an absolute `DATABASE_URL` for the existing
SQLite file. For Google, inject the same `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` used for linking into the **app service only**
through its private environment.
Use a clean environment, restrictive umask and no tracing, access logs,
crash uploads or shell tracing.

```sh
node apps/server/test/calendar-verification/serve.ts
```

This entry point binds to `127.0.0.1`, serves the built app, limits reads
and accepts only manual calendar refreshes as writes. The regular API
performs the sync. Background polling is disabled. The build header
required on refresh is public information to any process on the host.
Protect access to the whole host, even for read requests.

From the same release, the job supervisor runs **one** of these commands
as the job user with a clean environment and no provider credentials.

```sh
node e2e/calendar-verification/cli.ts verify-google
node e2e/calendar-verification/cli.ts verify-icloud
```

Use fixed argument arrays and a trusted Node executable. The only caller
choice is the job name. Give the caller only the bounded JSON result.
Do not expose process environment, stdin, a shell, arbitrary arguments,
the browser, the API, a container socket or file access. This repository
does not install a remote dispatcher. Configure the supervisor to stop the
entire job process group on timeout, with a private temporary directory.
Disable screenshots, HAR, traces and debug logging. Allow 25 seconds
for the CLI's hard deadline. The worker budgets 20 seconds for the
checks, up to 6 seconds per refresh and 2.5 seconds per read. Use a
small test calendar. Direct API responses must fit in 1 MiB.

## Interpret the result

A passing job checks the server build and pinned local link and account
before each of two refreshes. It checks the expected timed occurrence
after each refresh, including stable series revision, occurrence ID and
end time. Fresh headless Chromium checks the unique event title and
start clock in Agenda. A location match, a duplicate title or an event
on a different calendar cannot stand in for the pinned occurrence.
The browser receives checked loopback reads only. The change stream,
service workers, sockets and browser writes are blocked. The report includes the job, checked build when available,
completed checks, final stage, elapsed milliseconds and cleanup status.
Exit code zero means the checks passed.

A nonzero result is a stop signal. Inspect the reported stage locally.
For an identity failure, recheck the dedicated account and the operator's
pins before changing anything. Never accept the discovered values
automatically.

A lock directory named `run.lock` beside the pins serializes both jobs.
A dropped or timed-out refresh response leaves the server outcome
unknown. The runner retains the lock and reports cleanup as
`unconfirmed`. Do not retry automatically or expire a lock based on age.

1. Stop job dispatch. Check that the worker and browser have exited.
2. Confirm the private app is idle. If that is uncertain, stop it and
   wait for the process to exit. A lost reply alone tells you nothing
   about whether a sync is still running.
3. Inspect the isolated installation privately. Recheck the approved
   build, pins and last sync. Only the operator should remove a confirmed
   stale, empty lock with
   `rmdir /var/lib/fridgedoor-calendar-verification/run.lock`.
4. Restart the approved service if needed and allow one fresh run.

Retire test access and dispose of the isolated data and backups under
operator control when testing ends.

This checks one known timed event on an already linked calendar.
It does not exercise a live login, a natural poll, remote changes,
generic CalDAV, outbound edits, or real-provider interoperability in CI.
