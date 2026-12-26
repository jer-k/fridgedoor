# Original calendar roadmap

> Archived on 26 December 2026. This is the original design and build plan.
> Its phases and status labels describe earlier work. See the
> [current product roadmap](../ROADMAP.md) for present capabilities and open questions.

fridgedoor is built in phases. Each phase ends with something verified and
mergeable. Phases 0–2 are the foundation. Phases 3 and 4 depend only on
phase 2 and can run in parallel. Phase 5 brings everything together into the
app.

```text
0 Verification harness
└─ 1 Calendar core (model, RRULE, ICS)
   └─ 2 Server: persistence and API
      ├─ 3 External calendars (ICS feeds, Google, iCloud)
      └─ 4 Calendar UI (layout engine and views)
         └─ 5 App integration and wall display
            ├─ Tasks
            └─ 6 Later
```

## Principles

- **The calendar is a library first.** All calendar code lives in one
  workspace package, `packages/calendar`, which knows nothing about
  households, chores or fridgedoor. It will move to a standalone repo and npm
  later, so it may not import from `apps/*` or `packages/domain`. Like
  `effect`, it is one package with subpath exports, so a
  server never loads UI code:

  | Export                         | Contents                                                          |
  | ------------------------------ | ----------------------------------------------------------------- |
  | `@fridgedoor/calendar`         | Event model, recurrence, time zones, series edits                 |
  | `@fridgedoor/calendar/model`   | Browser-safe Schemas, types and tagged errors                     |
  | `@fridgedoor/calendar/ics`     | ICS parse and serialize                                           |
  | `@fridgedoor/calendar/sql`     | Portable migrations, versioned store, changes                     |
  | `@fridgedoor/calendar/sync`    | Conditional, bounded ICS feed synchronization                     |
  | `@fridgedoor/calendar/google`  | Pluggable Google auth, OAuth helpers, read sync                   |
  | `@fridgedoor/calendar/layout`  | Month weeks, overlap columns, agenda grouping                     |
  | `@fridgedoor/calendar/ui`      | Headless Effect UI views, plus `ui/base.css` and `ui/default.css` |
  | `@fridgedoor/calendar/testing` | Fixtures and fakes for consumers' tests                           |

  Only the calendar's UI modules load the `effect/ui` subpaths. An oxlint
  `no-restricted-imports` override enforces this boundary. `packages/domain` holds
  fridgedoor's own Schemas and the HttpApi contract. The domain and browser
  import calendar Schemas from `@fridgedoor/calendar/model`, which keeps
  recurrence and ICS dependencies off the client.

- **iCalendar-shaped from day one.** The model follows RFC 5545 concepts:
  `UID`, `DTSTART` with a `TZID`, `RRULE`/`RDATE`/`EXDATE`, overrides keyed
  by `RECURRENCE-ID`, and `SEQUENCE`. Google and iCloud can then round-trip
  without lossy mapping.
- **Time is wall-clock plus zone.** A timed event stores its local start time
  and IANA time zone, never only an instant. All-day events are dates, not
  midnights. Temporal is the date engine (native in Node 26). The browser
  gets expanded occurrences from the server, but uses Temporal for local
  dates. The web app loads `temporal-polyfill` where the browser lacks it,
  as Safari did before 27.3.
- **Recurrence is expanded on the server.** Clients ask for the occurrences
  in a range. Only the server reasons about rules and exceptions.
- **Every phase proves itself.** Each one adds to `pnpm verify` (see phase 0)
  and doesn't merge until it passes.

## Testing ladder

| Layer     | Tool                                          | Covers                                                      |
| --------- | --------------------------------------------- | ----------------------------------------------------------- |
| Pure      | Vitest + fast-check                           | Recurrence, DST, ICS round-trips, layout maths              |
| Story     | `effect/ui/testing` `Story`                   | A component's `update`: messages in, Model and Commands out |
| Scene     | `HtmlScene`                                   | A component's view: clicks and typing, rendered output      |
| Play      | `HtmlPlay` on `TestHost`                      | Real runtime, children, Layers, router, `TestClock`         |
| Server    | `@effect/vitest` + `NodeHttpServer.layerTest` | API on SQLite, and on Postgres when available               |
| Sync      | Fake provider servers                         | Google and CalDAV protocol behaviour, with no real network  |
| E2E       | Playwright (Chromium + WebKit)                | The real built app against a real server                    |
| Workbench | `*.cases.ts` at `/__workbench/`               | Visual review of named states (our Storybook)               |

## Phase 0: Verification harness

Lands before any feature, so every later phase plugs into it.

- `pnpm verify`: runs `pnpm check`, then builds the web app, starts the server
  on a throwaway SQLite database, serves the build and runs Playwright. It
  uses a running Postgres database when `TEST_DATABASE_URL` is set.
- Playwright projects: Chromium and WebKit, at tablet portrait and landscape
  sizes and a wall-display size, with touch emulation. The first spec is a
  smoke test of today's app: it loads, and the health status shows the database.
  Generate future visual baselines in CI so screenshots use consistent fonts.
  Visual baselines come in a later phase and will be generated in CI so the
  fonts match.
- Add an E2E seed script when specs need application data. The health smoke
  test runs against the migrated database.
- Effect UI workbench enabled in `apps/web/vite.config.ts`, plus a
  `app.cases.ts` to prove it.
- GitHub Actions: `pnpm verify` on every PR and on `main`, with separate SQLite
  and Postgres jobs. The Postgres job starts a service container.
- Add fast-check as a dev dependency for later phases.

**Done when** `pnpm verify` passes locally and in CI on both databases, and a
deliberately broken assertion makes it fail.

**Status: done.** CI passed on SQLite and Postgres, with Chromium and WebKit at every size ([#1](https://github.com/jer-k/fridgedoor/pull/1)).

## Phase 1: Calendar core

`packages/calendar` is pure and has no I/O.

- **Model** (Effect Schemas):
  - Calendar.
  - Event: UID, title, description, location, start/end as zoned date-time
    or all-day date, duration, status, sequence and timestamps.
  - Recurrence: RRULE, RDATE and EXDATE.
  - Overrides keyed by the original occurrence (`RECURRENCE-ID`), including
    cancelled occurrences.
  - Occurrence: a concrete instance with its source event and original
    start.
  - Fields for opaque provider metadata (source, external id, etag), so
    sync code has somewhere to keep it.
- **Recurrence engine:**
  - Expand an event into its occurrences in a range, applying EXDATEs,
    RDATEs and overrides.
  - Count and UNTIL limits, with an upper bound for infinite series.
  - Built on `rrule-temporal`, behind our own interface, so the library can
    be swapped.
- **Series edits** as pure functions:
  - edit or cancel one occurrence
  - edit "this and following", which splits the series and ends the
    original with UNTIL
  - edit the whole series, keeping overrides that still match
- **ICS:**
  - Parse VCALENDAR/VEVENT/VTIMEZONE into the model with `ical.js`.
  - Serialize the model back to ICS.
  - Unsupported properties are preserved, not dropped.
- **Tests:**
  - fast-check properties: occurrences are in order, inside the range, and
    keep their wall-clock time across DST.
  - Explicit cases for the March and November transitions and the repeated
    hour, plus a non-US time zone.
  - Fixture corpus in `packages/calendar/test/fixtures/` of real ICS exports
    from Google, iCloud and Outlook, each round-tripped.

**Done when** the fixture corpus round-trips, the DST properties hold, and the
package imports nothing from fridgedoor.

## Phase 2: Server persistence and API

- `@fridgedoor/calendar/sql` persists calendars, master events, overrides and
  per-calendar sync state using `SqlClient`. It expands candidate series
  through the calendar engine after filtering by the master's bounds or the
  patched bounds of active overrides. Calendar, event and override JSON uses
  the same Schemas on reads and writes.
- The server runs calendar and app migrations at startup. Calendar tables use
  `CALENDAR_TABLE_PREFIX` (default `calendar_`) and keep their own migration
  history. The `fridgedoor_` tables hold members and calendar ownership and
  source (`local`, `ics`, `google` or `caldav`).
- The HttpApi serves member, calendar and event CRUD, and expands
  `GET /api/occurrences?from&to&timeZone&calendars&members`. The bounds are
  instants, the read time zone is required, and optional calendar and member
  filters intersect. Each filter accepts up to 200 IDs. Calendar reads join the
  owner and source in the same statement as the calendar and version.
- Series edits support `this`, `following` and `all`. A `this` edit with a
  null patch cancels that occurrence. Splitting and replacing overrides happen
  in one transaction.
- `POST /api/calendars/:calendarId/import` accepts one VCALENDAR as
  `text/calendar` and atomically upserts masters by UID and detached overrides
  by recurrence key. Detached occurrences without a master become standalone
  events. Omitted UIDs and override keys are retained. Detached-only imports
  preserve calendar metadata. `CALENDAR_ICS_MAX_BYTES` defaults to 10 MiB.
  Uploads above the limit receive a typed 413 before parsing or version checks.
  Writes reject invalid preserved ICS with 400. `GET /api/calendars/:calendarId/feed.ics`
  serializes the stored calendar and returns a typed 500 for unreadable feeds.
- Writes compare opaque versions and return 409 on conflict. The calendar
  version also changes when one of its events changes. The store's generic
  sync-state writer rotates the calendar version. Feed-only bookkeeping
  leaves the calendar version unchanged.
- `GET /api/changes` streams `ready` and `changed` SSE messages. Clients can
  refetch on either message. The stream publishes after successful commits.
- **Tests:** store and HTTP integration tests run on SQLite and on Postgres
  when configured. They cover prefix isolation, overrides, all edit scopes,
  stale writes, rollback, ICS round-trips and SSE.

**Done when** the API serves correct occurrences for repeating events with
overrides on both databases.

## Phase 3: External calendars

Can run in parallel with phase 4.

- **3a: ICS subscriptions (read-only, built).** Create or update a calendar
  with source `ics` and a feed URL, including Google-style secret addresses
  and iCloud-style `webcal://` links. Creation and URL changes require a
  successful snapshot. Download and parse failures return 422 with a
  diagnostic that omits the address. URLs are write-only in the API.
  Calendar reads include last sync, last error and next attempt.
  `POST /api/calendars/:calendarId/refresh` refreshes immediately. Event
  mutations and uploads to subscriptions return 403.
  One scoped worker per server polls enabled subscriptions with a
  configurable interval (15 minutes by default), jitter and capped
  exponential backoff. Feed requests use conditional HTTP and share the
  upload byte limit. Snapshots replace UIDs and override keys atomically.
  A 304 or identical snapshot leaves event versions and change
  notifications untouched. SQLite and Postgres tests use a synthetic
  HTTP client. Subscription setup is available through the API.
- **3b-1: Google read sync (built).** `@fridgedoor/calendar/google` puts
  every auth method behind a `GoogleAccessToken` service. The library ships
  refresh-token and static Layers, and other hosts can supply their own.
  fridgedoor's default is bring-your-own OAuth client: each household creates
  a Google Cloud client and connects accounts with the `pnpm google:connect`
  desktop loopback helper, so the server needs no public domain. A web
  redirect flow is available for installs with an HTTPS origin, such as
  Tailscale HTTPS. See [google-setup.md](../google-setup.md).
  - Scopes: `calendar.events` and `calendar.calendarlist.readonly`, with
    offline access and PKCE (S256).
  - Initial full sync, then incremental sync with `syncToken` about every
    5 minutes on the shared poller. All pages are applied in one
    transaction with the new token. A 410 replaces the mirror with a full
    listing. Rate limits and 5xx are typed retryable errors and honour
    `Retry-After`.
  - Masters map by `iCalUID`, instances become overrides keyed by
    `originalStartTime`, and cancelled instances become cancelled overrides.
    Google event IDs and ETags are kept per master and override in
    `<prefix>remote_events` for 3b-2.
  - Google calendars are read-only and return 403 for local writes.
  - Accounts and calendar links live in `fridgedoor_google_accounts` and
    `fridgedoor_google_calendars`. The API never returns refresh tokens.
  - Tested against an in-process fake Google server that simulates the
    token endpoint, paging, sync tokens, deletions, cancelled instances,
    410s and rate limits.
- **3b-2: Google writes.** Push local event edits with etag `If-Match`
  preconditions and lift the read-only restriction.
  - A documented conflict policy, for example: on 412 the provider wins and
    the local edit is kept as a conflict copy.
  - Extend the fake server with etag conflicts.
  - Optional push channels for installs that Google can reach over public
    HTTPS. They trigger incremental syncs and are renewed before they
    expire. Polling stays the default.
- **3c-1: CalDAV read sync (built).** The iCloud preset uses an app-specific
  password. Generic accounts use the same Basic credential Layer for
  servers such as Fastmail, Nextcloud and Radicale. See
  [caldav-setup.md](../caldav-setup.md).
  - Use `sync-collection` (RFC 6578) with a cursor, or compare collection
    change tags and resource ETags when the server lacks sync support.
    Commit the changes and cursor together after all pages and multigets.
  - One resource href and ETag in `remote_events` represents an ICS
    master and its overrides. CalDAV calendars reject event writes and ICS
    uploads with 403.
  - Accounts and links live in `fridgedoor_caldav_accounts` and
    `fridgedoor_caldav_calendars`. The shared scheduler polls every five
    minutes by default. An in-process DAV server tests discovery, redirects,
    pagination, deletions, expired tokens, fallback sync and backoff.
- **3c-2: CalDAV writes.** Push local edits with ETag `If-Match` preconditions,
  using the resource href in the mirror. Share 3b-2's conflict policy for
  HTTP 412 and test conflicts on updates and deletes before lifting the
  read-only restriction.

**Done when** each provider passes its fake-server suite, and one manual sync
against a real account works (recorded in the PR).

## Phase 4: Calendar UI

Can run in parallel with phase 3.

**4a is done.** The browser-safe layout engine, headless Agenda, and opt-in
default theme are implemented. Layout has property and DST tests. Agenda has
Story and Scene tests, six workbench cases, and Playwright coverage at the
tablet portrait, tablet landscape and wall viewports.

**4b remains.** Build the Week and Day time grid with a now-line, scroll-to-now
and slot interaction, the Month grid with event chips and overflow, and the
mini-month navigator on ui-kit's Calendar. Add Story, Scene and workbench
coverage for those views.

- **Layout engine** in `@fridgedoor/calendar/layout` (pure):
  - the weeks of a month for a locale's first weekday
  - packing overlapping timed events into columns
  - the all-day and multi-day event strip
  - "+N more" overflow per day
  - grouping the agenda by day
- **Headless views** in `@fridgedoor/calendar/ui`, following ui-kit's style
  (parts, ARIA, keyboard navigation, no styling):
  - Agenda / Today
  - Week and Day time grid, with a now-line and scroll-to-now
  - Month grid with event chips and overflow
  - A mini-month navigator built on ui-kit's `Calendar`
  - Tap-to-select a slot and an event, emitted as events for the app to
    handle
- **Styling contract.** The views stay headless, and the styling hooks are
  public API from the start, so a theme can change without breaking
  consumers:
  - A root `data-calendar-root` attribute with `data-view`, and a stable
    `data-part` on every part (`day-cell`, `time-slot`, `event`,
    `overflow-trigger`, `now-line`, …).
  - Independent state flags, because states overlap: `data-today`,
    `data-selected`, `data-outside-month`, …
  - CSS custom properties under `--fd-calendar-*`, for surface, text, muted
    text, grid line, focus ring, today, selected, now-line, radius, font size,
    minimum target size and slot height. Each event also gets
    `--fd-calendar-event-accent`/`-bg`/`-text`, which fridgedoor sets from
    the member colour.
- **Swipe paging.** Use the headless Pager in `@fridgedoor/components/pager` for
  day, week and month navigation. The headless Carousel in
  `@fridgedoor/components/carousel` shares its gesture engine and supports
  responsive strips, free dragging, automatic height and looping fade
  slideshows. Use fade mode for the wall-display photo frame and the
  headless Lightbox in `@fridgedoor/components/lightbox` for opening and
  zooming photos in a modal.
- **Calendar styles:** `@fridgedoor/calendar/ui/base.css` for mechanics and
  `@fridgedoor/calendar/ui/default.css` for the opt-in default theme.
  - Plain CSS scoped to the calendar root, keyed on the data attributes and
    variables above. No Tailwind, so npm consumers need no build setup.
  - Light and dark, plus a `wall` density with larger type.
  - 44px minimum touch targets.
  - Checked in portrait and landscape, with dense overlaps and overflow.
  - Possibly later: a small adapter that maps
    [effectcn](https://www.effectcn.com)'s Tailwind tokens (`--background`,
    `--ring`, …) onto ours, and a shadcn-style registry entry. Both wait
    until they've been tested in a plain Effect UI app. effectcn's own source
    has no confirmed licence and doesn't type-check against our Effect UI
    pin, so it is a reference only.
- **Tests and review:**
  - Stories and Scenes for every view
  - Cases for each notable state: empty, dense overlaps, multi-day, DST
    day, all-day only
  - Every Case visible in the workbench

**Done when** every view has Story, Scene and Case coverage, and the layout
maths has property tests.

## Phase 5: App integration and wall display

- Pages for Today, Week and Month, with routing and URL state (date and
  view).
- Filter by member.
- Event colours come from the member.
- Create and edit happen in a `Drawer`:
  - `DatePicker` and time fields
  - an RRULE editor covering the common presets plus custom rules
  - edit-scope prompt for repeating events
- Settings for members, calendars and subscriptions, including connecting a
  Google account.
- **Wall display mode:**
  - full screen, large type
  - rolls over to the new day at midnight
  - live updates from the change stream
  - wake-lock groundwork
  - stays stable when left running for days
- **E2E tests:**
  - Playwright flows on tablet and wall sizes: create a repeating event,
    edit one occurrence, change view.
  - A soak spec: advance the clock past midnight and a DST change, and
    check that memory stays flat.

**Done when** `pnpm verify` covers these flows on Chromium and WebKit.

## Tasks

- **PR A — Domain and server.** Tasks support shared chores, per-person
  checklists, day parts and recurring schedules. The API expands occurrences
  and records who completed each slot and when. It seeds the By person and
  By time of day views.
- **PR B — Task board.** Show per-person columns, including Up for Grabs, and
  time-of-day lists grouped by Morning, Afternoon, Evening and Anytime.
  Support check-off, undo, skip and live updates.
- **PR C — Editing.** Create and edit tasks in a Drawer and customize saved
  boards with the view editor.
- **Deferred.** Rewards and stars, allowances, lists, tasks on calendar
  views, a card mode for routines, streaks and per-device default views.

## Phase 6: Later

- Drag to move and resize events
- Reminders and notifications
- Per-member column view
- Meal plans
- Photo and night mode
- PWA install
- fridgedoor as a CalDAV server, so phones and desktop apps sync natively
  (iOS Calendar, DAVx⁵ on Android, Thunderbird). Phase 2's ICS feed already
  gives read-only phone subscriptions.
- Extracting `packages/calendar` into its own repo and publishing it
- Encrypting stored Google refresh tokens and CalDAV passwords at rest.
  Database backups currently contain these credentials.
- Broader API authentication. Outside [household administration](../admin.md),
  the API relies on a trusted household network.

## Prior art

[Kinwall](https://github.com/JohnDuprey/kinwall) is a mature, AGPL-licensed,
self-hosted family wall calendar and household organizer built with Hono and
React. We use it **only as a product reference**: read its README, docs and
`SPEC.md` for features and UX, but never copy, port or paraphrase its source
code into fridgedoor. fridgedoor is built from scratch on Effect.

Ideas worth taking from it:

- ICS edge cases for the phase 1 fixture corpus: a `TZID` with no matching
  `VTIMEZONE`, all-day events read in the host's time zone, and very
  long-running series.
- Deterministic occurrence ids, so local overrides (members, categories) on
  synced events survive a resync, per occurrence and per series.
- Wall-display behaviour: drift back to today after interaction, a night
  mode (dim clock or photo slideshow), and pairing a screen with a code or QR.
- Parents sign in with passkeys; wall screens and kids' tablets pair and never
  see settings.
- API-first: the UI is one client of a documented API, alongside automations.

## Open decisions

- **iCloud (decided):** Public calendars can use ICS subscriptions. Private
  calendars use the iCloud CalDAV preset shipped in 3c-1. Writes follow in
  3c-2.
- **Google sign-in for self-hosting (decided):** each household brings its
  own OAuth client. Google only redirects to `https` or loopback addresses,
  so the default is a desktop loopback helper that hands the refresh token
  to a LAN-only server, and the web redirect flow is an option for HTTPS
  installs. Google's limited-input device flow does not allow calendar
  scopes. A hosted relay could be added later as another credential Layer.
- **Package names** for the calendar packages, decided when they're
  extracted. We own the `@fridgedoor` npm scope, so `@fridgedoor/calendar`
  is available.
