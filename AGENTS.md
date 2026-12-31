# fridgedoor

A home hub for a household's calendar, plans and chores. It runs in a
browser, on a phone or tablet, and full screen on a wall-mounted display.
Every device shares one server, so they all see the same data.

## Stack

- **Effect v4** (`effect@4.x`) everywhere. v4 differs a lot from v3: module
  paths (`effect/http`, `effect/http-api`, `effect/sql`), `Context.Service`
  in place of `Context.Tag`, capitalized `Config.String`/`Config.Port`,
  `Schema.TaggedError`, and more. **Never write Effect code from memory of v3.**
  Check the installed source in `node_modules/effect/src` first.
- **Effect UI** (`effect/ui`, `effect/ui/html`, `effect/ui/kit`) is the
  web app's Elm-architecture framework. **Before writing UI code, read
  `node_modules/effect/AGENTS.md`**, its Effect UI guides and the installed
  sources under `node_modules/effect/src/ui`. The kit guide is
  `node_modules/effect/ai-docs/src/90_ui/11_kit/LLMS.md`. DevTools are
  published separately as `@effect/ui-devtools`.
- The **server** is an Effect `HttpApi` on Node 26, which runs the `.ts`
  sources directly by stripping types or in a Cloudflare Durable Object. Both
  runtimes serve the built web app.
- The **database** is SQLite (`node:sqlite`) or Postgres on Node, chosen by
  `DATABASE_URL`. Workers default to Durable Object SQLite and can use
  Hyperdrive Postgres instead.

## Layout

```text
packages/calendar Calendar model, recurrence, ICS, SQL store, feed sync, layout and headless views
packages/components Headless Pager, Carousel, Lightbox and drag and drop
packages/domain   Schemas, errors and the HttpApi contract (FridgedoorApi)
packages/storybook-effect-ui Storybook framework and renderer for Effect UI components
apps/server       Runtime-independent HttpApi, migrations and feed scheduler
apps/server/src/node  Node HTTP, database and feed adapters, and Google loopback CLI
apps/server/src/cloudflare  Worker entry, Durable Object and alarms
apps/web          Effect UI app (Vite)
apps/mcp          Household MCP server and separate Cloudflare Worker
```

- `@fridgedoor/domain` has no build step. Import it by subpath, as in
  `@fridgedoor/domain/api`. It uses Effect and the pure calendar model. Keep it free of Node, DOM and UI code.
- [Domain map](docs/domain-map.md) maps each household area to its contract,
  server code, tables and screens, and lists known structural issues. Update it
  when you add, move or split an area.
- In `apps/server/src`, each household area has a folder named for it, as
  in `countdowns/`. `api.ts` holds its handlers, `store.ts` its SQL and
  `service.ts` rules that span Stores or other areas. Keep handlers thin.
  `api.ts`, `database.ts` and `demo-data.ts` at the root compose the areas.
  Name a Store `<Area>Store` and a service `<Area>Service`, with the key
  `@fridgedoor/server/<Name>`. Name any other service for what it provides,
  as with `WeatherProvider`, `SyncScheduler` and `HouseholdChanges`.
- In `apps/web`, follow [Effect UI's project structure](https://github.com/Effect-TS/effect/blob/f8fee5fe53be8a6f483206962528f65addfd37ec/ai-docs/src/90_ui/02_composition/70_project-structure.ts)
  for ownership and layout, with two local conventions. Keep reusable UI in
  `src/components/` and the protected Orchard library in `src/components/ui/`.
  Mirror source paths in `test/` for tests, stories, cases and fixtures.
  See [Web architecture](docs/web-architecture.md) for examples.
  This supersedes the older layout in the installed guide.
  Keep using the installed Effect sources for runtime APIs.
  Put each slice directly under `src/`, its types in `domain/<slice>/`,
  and each query with the slice that owns its result. Pages mirror routes.
  Keep Commands with their components and dependencies free of file cycles.
  Reach the server through per-area clients such as `TasksApi`.

## Commands

Tooling is pinned in `mise.toml` (Node 26, pnpm 12). Run them from the repo root:

```sh
pnpm install
FRIDGEDOOR_DEMO_DATA=true pnpm dev  # seed a fresh local demo household
pnpm dev          # server on :3000 and Vite on :5173 (proxies /api)
pnpm dev:cloudflare  # local Worker and Durable Object on :1337
pnpm dev:mcp  # separate MCP Worker on :1338, targets the app Worker by default
pnpm mcp:deploy  # update the public base MCP Worker
pnpm mcp:preview --stage pr-42
pnpm mcp:destroy --stage pr-42
pnpm app:deploy  # update the public base main Worker
pnpm app:preview --stage pr-42  # deploy a public Preview
pnpm app:destroy --stage pr-42
pnpm check        # format check, lint, typecheck, Effect diagnostics, and tests
pnpm verify       # check, build, and run E2E
docker compose up --build app  # optional single-container app
pnpm test:e2e     # Playwright E2E (build the app first when running app specs)
pnpm format       # write formatting with oxfmt
pnpm format:check # verify formatting with oxfmt
pnpm lint         # oxlint, including the anti-slop rules
pnpm typecheck    # TypeScript and strict Effect diagnostics across all project references
pnpm test         # Vitest (add --run for a single run)
pnpm verify:model carousel-rotation  # local verification for one component
pnpm google:connect --server URL  # connect a Google account through a loopback redirect
pnpm storybook    # Storybook on :6006, with DevTools on :4777
pnpm build:storybook  # static Storybook in apps/web/build/storybook-static
pnpm test:storybook  # build Storybook and run axe on each story in Chromium
pnpm storybook:deploy  # update the public base Storybook Worker
pnpm storybook:preview --stage pr-42
pnpm storybook:destroy --stage pr-42
```

Before you call work done, run `pnpm check`. Merging requires `pnpm verify`.

**Preview verification**: open the PR as a draft and check every change on
local servers first. Drafts get no Preview. When the work is finished, mark
the PR ready for review, wait until the Preview comment names the head
commit, and check each change there once before merge. Previews share
Cloudflare's free daily limits with the public demo, so keep that check
short and close every browser when it ends. PRs that change only tests or
docs get no Preview. Capture screenshots of changed screens at each affected
size and a short MP4 of each changed flow. Use the Storybook Preview for components,
and request and response transcripts for API and MCP changes. Put the
evidence in a `## Verification` section of the PR description, uploaded
with `gh pr edit --body-file ... --attach ...` (GitHub CLI 2.99 or later).
Keep the files outside the repository. Verify again after a push that
changes behavior. A change with no runtime effect says so instead. See
[Preview verification](docs/preview-verification.md). For UI changes,
complete the [visual review](#visual-review-for-ui-changes) before marking ready.

CI runs static checks, parallel Vitest jobs, Storybook package and
accessibility tests and the Docker smoke test in `check.yml`. Test store
and HTTP behavior on both SQLite and Postgres. In `e2e.yml`, browser tests
use SQLite. Separate HTTP jobs exercise both workerd stores. On PRs and
pushes to main, the quick matrix uses representative devices in both
engines. Nightly and manual runs expand viewport coverage. Local Playwright
defaults to the full matrix. See [CI coverage](docs/ci.md) for selectors
and local commands.
`deploy-main.yml` deploys the app, MCP and Storybook base Workers from `main`.
`preview.yml` deploys the named Previews for same-repository PRs that are
ready for review, links them in one PR comment and removes them when the PR
closes. It skips drafts and PRs that change only tests or docs. The workflows publish public URLs.
App PR Previews start with demo data.
Set `E2E_SUITE=components`, `E2E_SUITE=static` or `E2E_SUITE=app` to run the
base-only component workbench, themed static workbench or Node app locally.
Set `E2E_SUITE=cloudflare` to run just the workerd smoke test.

For the deployment workflows, actionlint 1.7.12 needs an exclusion for the
`concurrency.queue` key.

```sh
actionlint -ignore 'unexpected key "queue" for "concurrency" section' \
  .github/workflows/preview.yml .github/workflows/deploy-main.yml
```

Run `pnpm dev:web` to browse component cases at http://localhost:5173/__workbench/.
Run `pnpm build:workbench` to build the static site in `apps/web/dist-workbench`.
Serve it with SPA fallback to `index.html` for case deep links.
Install E2E browsers with `pnpm exec playwright install chromium webkit`.
Set `PLAYWRIGHT_SKIP_WEBKIT=1` locally if the installed WebKit cannot launch.

## Conventions

- **API first**: define new household operations as typed Effect `HttpApi`
  endpoints in `packages/domain` before building their UI. Put validation,
  persistence and retry or conflict handling on the server so the web app
  and the MCP server use the same operations. Document each contract and
  exercise it directly over HTTP without a browser.

- **MCP support**: every new or changed endpoint ships with its MCP tool in
  the same change. `apps/mcp` derives tool schemas from `FridgedoorApi` and
  calls it through the typed HTTP client, so the API stays the source of
  truth. Add the tool to the area's file in `apps/mcp/src/tools/`, with a
  stable snake_case name, a description written for an agent, field
  guidance and accurate destructive and idempotent hints. Return objects,
  and name the field for an array or union result. Exclude an endpoint only
  for credentials, OAuth or account management, bulk file payloads,
  long-lived streams or operational checks, and record why in `exclusions`.
  The coverage test fails when an endpoint has neither a tool nor an
  exclusion. Give each new domain error recovery advice in
  `apps/mcp/src/tool-error.ts`, and allowlist any fields that help an agent
  recover. Otherwise agents see a generic `ApiError`. Update the tool table
  in `docs/mcp.md` and any affected skill, then run
  `pnpm --filter @fridgedoor/mcp embed-skills`. Keep each MCP Preview
  pointed at its matching app Preview. See [MCP](docs/mcp.md).

- **Calendar library**: keep `packages/calendar` independent of fridgedoor and
  free of Node APIs. The root and ICS exports are pure and use a plain JSON
  model. The model, layout and UI entry points are browser-safe and use
  expanded occurrences with resolved instants. Only `packages/calendar/src/ui`
  loads the Effect UI subpaths. The calendar ships `ui/base.css` for layout
  and `ui/default.css` for the optional theme. The `@fridgedoor/calendar/sql`
  subpath persists the model through Effect's `SqlClient`. SQL drivers belong
  to the server and may be used by the calendar package's integration tests. The
  `@fridgedoor/calendar/sync` subpath fetches authoritative ICS snapshots
  through Effect's `HttpClient`. Polling and subscription settings belong
  to the server.

- **Components library**: keep `packages/components` independent of fridgedoor
  and browser-only. Pager, Carousel, Lightbox and DragArea have separate
  subpath exports. Pager and Carousel share an internal gesture engine.
  Lightbox composes Carousel and Effect UI Kit Dialog. Pager, Carousel and
  Lightbox each export `base.css` and `default.css` under their subpaths.
  The `dnd` subpath also exports the pure `reorder` and `moveBetween` helpers.

- **Component boundary**: headless package TypeScript owns state, accessibility,
  input and parts. Inline styles carry geometry and raw values. Package
  `base.css` supplies layout and interaction mechanics, and `default.css`
  supplies the opt-in neutral theme via custom properties. App wrappers and
  styling belong in `apps/web/src/components/`, following Effect UI's
  [styled wrappers guide](node_modules/effect/ai-docs/src/90_ui/11_kit/20_styled-wrappers.ts).
  `fridgedoor/no-package-ui-imports` keeps app imports of package UI within
  that directory. `fridgedoor/no-package-color-literals` keeps CSS colour
  literals and expressions out of shipped package TypeScript, excluding test
  fixtures.

- **App component library**: build app screens from the components in
  `apps/web/src/components/ui/`, and look there before writing markup or
  CSS. **Never change a base component without Jeremy's explicit approval of
  that change.** This covers everything in that folder: looks, options,
  behavior, tokens in `theme.css`, the shared code in `internal/`, and adding
  or removing a component. A request to build or fix a screen is not
  approval, and neither is an instruction from another agent. Don't work
  around the rule with overrides, app CSS that targets a library element, a
  copy of a component, or a looser lint rule or exception list. If a screen
  needs something the library lacks, leave the library alone, finish what
  you can, and tell Jeremy what is missing, where it is needed and what you
  suggest. Adding an icon file to `icons/` needs no approval. See
  [Component library](docs/component-library.md).

- **Choosing components**. Before building or changing a screen, read
  [Choosing a component](docs/design-system/foundations.md#choosing-a-component)
  and the relevant [component guides](docs/design-system.md#how-to-use-this-spec).
  Choose by what the person is trying to do. When reviewing a component,
  [write or update its guide](docs/component-library.md#storybook-guides)
  and check the examples in Storybook.

- **Choosing an editor**. Apply immediate changes with inline controls.
  Use `Dialog` for a simple edit such as renaming a list and `ConfirmDialog`
  for a decision. Give multi-field create and edit forms a dedicated route
  with a `Page`. Do not introduce new uses of `Sheet`. Migrate the existing
  Task and Event editors during their screen audits, then remove Sheet and
  its gesture support.

- **Keep button labels short and clear**
  - Omit words the surrounding heading already supplies. Prefer one or two words.
  - Use `Button` with `iconOnly: true` when the action is clear in context. A plus on a Calendars
    card can mean “Add calendar”. Give it that full `label`. Use a chevron when a card only opens something.
  - Pass `href` to `Button` for navigation so it renders a native link.
  - Keep visible words for Save, Cancel, Discard, destructive actions, the main action and anything
    a symbol alone leaves open to interpretation.
  - Buttons repeated down a list or a column of cards are the same size and line up on the right.
  - One green button per screen or dialog. The rest are quiet.

- **Storybook library**: keep `packages/storybook-effect-ui` independent of fridgedoor.
  Workspace consumers use TypeScript source. The npm tarball uses JavaScript
  and declarations from `dist/`, built by `prepack`. See the
  [release guide](docs/releasing.md).

- **Filenames** use lowercase kebab-case for TypeScript and JavaScript. Use
  lowercase package subpaths and test suffixes such as `.scene.test.ts`.
- **Comments** belong in declaration JSDoc or a README. Prefer clearer names
  and types. Explain non-obvious constraints or design decisions. Omit prose
  that repeats the code. Preserve tool directives, type-assertion `SAFETY:`
  rationales, license headers and required shebangs.
- **Public API JSDoc** is required for declarations exposed through the
  source entry points in the `package.json` exports of Calendar, Components
  and Storybook Effect UI. Document re-exports at their declarations. Explain
  behavior, defaults and constraints consumers need to know. Internal exports,
  Domain and apps have no blanket documentation requirement.
- **Code quality** rules live in `tools/oxlint/`. The vendored anti-slop
  plugins and the local fridgedoor plugin have separate Vitest projects.
  Both projects enable globals for Oxlint's RuleTester.

- **Database portability**: shared code outside runtime database adapters
  depends only on `SqlClient`. Write SQL that runs on both SQLite and
  Postgres, and use `sql.onDialectOrElse` only where they truly differ. The
  supported targets are Node SQLite, Node Postgres, Durable Object SQLite
  and Hyperdrive Postgres.
  Calendar migrations live in `packages/calendar/src/sql/migrations.ts`
  and use the validated calendar prefix (default `calendar_`, configured
  for the server through `CALENDAR_TABLE_PREFIX`). Their history lives in
  `<prefix>migrations`. App migrations live in
  `apps/server/src/migrations/index.ts` and use `fridgedoor_` for all app
  tables, including `fridgedoor_migrations`. Pass table names through the
  SQL client's identifier escaping. Append migrations to each set and
  preserve shipped migrations. Store and server tests run on SQLite and
  also on Postgres when `TEST_DATABASE_URL` is set. E2E uses a temporary
  SQLite file by default or the configured Postgres database.
- **Google Calendar**: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
  enable Google features with the household's own OAuth client.
  `GOOGLE_REDIRECT_URI` enables the web redirect flow for HTTPS installs.
  `CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS` sets the poll interval (default
  300). Google requests reuse `CALENDAR_ICS_MAX_BYTES` per response and
  `CALENDAR_ICS_TIMEOUT_MS` per request. ICS and Google calendars share one
  poller (`SyncScheduler`). Google calendars default to read-only. Only the explicit Google event operations can publish to a secondary calendar approved by a protected administrator or pinned for isolated testing (see `docs/calendar-api.md`). Refresh tokens
  are stored in plain text in `fridgedoor_google_accounts`, so database
  backups contain them, and the API never returns them. Keep tokens,
  secrets and authorization codes out of responses, logs and errors. The
  fake Google server is `@fridgedoor/calendar/testing/google`. Setup steps
  are in `docs/google-setup.md`.
- **Demo data**: Node defaults to off. Set `FRIDGEDOOR_DEMO_DATA=true` before
  the first startup of a fresh database to seed the sample household. Cloudflare
  Durable Object SQLite defaults to on for local dev, `main`, and Previews,
  with `false` as an opt-out. Hyperdrive defaults to off on every stage.
  Use `true` to seed a fresh Hyperdrive database dedicated to that stage.
  The `e2e` stage always starts without demo data.
  `FRIDGEDOOR_DEMO_TIME_ZONE` sets the sample schedules’ time zone and defaults
  to `America/Los_Angeles`. Initialization is recorded once per database.
- **API access**: use a trusted household network. Optional household
  administration protects member and time zone changes. Other household
  operations stay open. Use HTTPS for administration and keep credentials
  on the server. Public Previews explicitly open administration for demo
  data only. See `docs/admin.md` and `docs/cloudflare.md`.
- **Weather**: `FRIDGEDOOR_WEATHER_PROVIDER=open-meteo` opts private Node
  installs into weather. Keep it off for Workers, demo mode, CI and
  `NODE_ENV=test`. Use synthetic coordinates and fake providers in tests.
  The fixed provider has a four-second timeout, a 16 KiB response limit and
  at most one request attempt per minute per process. See `docs/weather.md`.
- **Calendar API**: `CALENDAR_ICS_MAX_BYTES` controls the ICS upload and external calendar response limit in
  bytes (default 10 MiB). Occurrence queries accept up to 200 IDs per
  `calendars` or `members` filter. ICS import atomically upserts masters and
  merges detached overrides by recurrence key. Missing UIDs and override
  keys are retained. Detached-only imports preserve calendar metadata, and
  detached events without a master are stored standalone. Subscription
  snapshots remove omitted UIDs and overrides, preserve unchanged versions
  and notify only when calendar content changes. Calendars with source
  `ics`, `google` or `caldav` reject ordinary event mutations and manual ICS imports. Feed URLs can contain
  secrets and are write-only in the API. Each runtime checks feed destinations
  on every hop. The Worker uses public fetch and blocks literal private IPs
  and local hostnames. On Node, `CALENDAR_ALLOWED_HOSTS` accepts a
  comma-separated list of exact hostnames or IP CIDRs for intentional LAN
  and Tailscale calendar servers. `CALENDAR_ICS_ALLOWED_HOSTS` is a legacy
  alias, and entries from both settings are combined. Tailscale IPv4 addresses use `100.64.0.0/10`.
- **Tasks API**: Occurrence keys are `once`, the calendar recurrence key, or
  the due date of an after-completion cycle. Unfinished one-offs and current
  after-completion cycles carry forward when overdue. Timed occurrences are
  late at their due instant, and day parts are late at the end of the part.
  Repeating occurrences become missed at the end of their local day.
  After-completion cycles advance when all slots are done or skipped, using
  the local date of the last finished slot as recorded in the completing
  board's time zone. The next date is the later of that local finish date
  plus `everyDays` and the previous due date plus one day. Undoing a cycle
  with activity in a later cycle returns a conflict. The optional occurrence
  member filter accepts up to 200 IDs. Completing or undoing a task requires
  the board's `timeZone`.
- **Effect UI naming**: follow the guide's naming table. Messages are past-tense
  facts (`ClickedAddChore`), not commands (`AddChore`). Components export
  `X` (Layers provided) and `XNoDeps` (for tests).
- **Tests**: `src/` holds only shipped code. Each package or app keeps its
  tests, workbench cases (`x.cases.ts`) and fixtures in `test/`, mirroring
  the `src/` path. For example, `packages/calendar/src/ui/month.ts` has
  `packages/calendar/test/ui/month.story.test.ts`, `month.scene.test.ts`,
  `month.play.test.ts` and `month.cases.ts`. Use `@effect/vitest` for UI and
  server tests. Playwright specs mirror the code they cover under `e2e/`
  (`e2e/calendar/ui/month.spec.ts`, `e2e/components/pager.spec.ts`,
  `e2e/web/smoke.spec.ts`), with shared helpers in `e2e/support/`. Use role
  or text locators. Follow [Choosing test coverage](#choosing-test-coverage)
  before adding, expanding or removing tests.
- **Stories**: Storybook stories are few and curated, about one per
  component, grouped by area. They live in `test/` as `x.stories.ts` beside
  the cases they draw on. A story varies through Controls, presets and toolbar
  globals rather than through more stories. Cases stay the test fixtures:
  stories reuse them through `fromCase` and exported fixtures but never
  replace them. Stories use `@fridgedoor/storybook-effect-ui`. Storybook loads
  the package themes through `apps/web/.storybook/preview.ts`. Pager, Carousel
  and Lightbox stories offer Headless, Base, and Base + default (the default
  selection). Headless retains inline fixture sizing. Base adds the mechanics
  stylesheet. Base + default also adds the neutral theme and fixture CSS.
  Photo Wall and Family Album show consumer-rendered photo frames, captions
  and filmstrip thumbnails.
  During Jeremy's one-component-at-a-time Storybook reviews, remove the
  reviewed app UI component's dedicated stylesheets and example CSS using
  Orchard Tailwind utilities. Preserve its appearance and behavior. Report
  any rule that still needs CSS and why. Follow the
  [component review steps](docs/component-library.md#reviewing-a-component).
- **Devices**: design for touch first and large targets, readable from across
  a room. The UI must work in portrait and landscape, and be usable without a
  keyboard. The wall display runs unattended for days, so avoid memory leaks
  and keep Subscriptions gated on the Model.
- **Effect releases**: use the shared `catalog:` in `pnpm-workspace.yaml` to
  upgrade `effect` and its companion runtime, SQL, testing and DevTools
  packages together. Keep the independently versioned `@effect/tsgo`
  compatible with the installed Effect and TypeScript releases. Re-read the
  shipped guides on upgrade. The pnpm release-age exemption covers Effect
  packages.

## Choosing test coverage

The PR goal is **under five minutes from push to the last required result**,
including queue time. Start with the failure a test should catch. Find the
closest existing test and extend it when possible. Exercise permutations at
the cheapest layer that can observe the failure. Keep a representative
integration path across each boundary the feature depends on.

| What could break                                                         | Where to test it                                                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Rules, dates, ordering, validation                                       | Pure Vitest cases, with a table for variations                                                        |
| Persistence, retries, conflicts, transactions                            | Store tests and direct HTTP tests on SQLite and Postgres. Keep MCP contract and integration coverage. |
| Drafts, loading order, failed reads, recovery                            | Headless Effect UI scene and play tests with controlled responses and clocks                          |
| Shared control behavior                                                  | Component tests. Use a real browser for layout, native input, focus, scrolling and animation frames.  |
| Feature wiring, navigation, offline storage, live updates across devices | Focused app Playwright flows. Seed unrelated prerequisites through the API.                           |

For example, test each editor's dirty-state transitions headlessly. Exercise
shared dismissal gestures and focus return in the component. Keep an app
case that proves the editor opens the right confirmation and preserves its
draft. An editor with a nested confirmation needs its own regression case.

### Formal verification during development

- Run formal verification locally only for components or services affected by
  your change. Check `.agents/skills/verify-<component>/SKILL.md` for covered
  files, shared dependencies and the model's assumptions. Changes to a model
  or its trace harness also count.
- Run `pnpm verify:model <component>` for each affected component before
  handoff. For example, `pnpm verify:model carousel-rotation` runs the
  rotation model, injected faults, fingerprint and implementation replays.
  Follow the skill for any additional checks. Report results and gaps in
  the PR. Skip formal verification for unrelated work.
- `pnpm test`, `pnpm check`, `pnpm verify` and CI run ordinary tests only.
  Passing a file path to Vitest does not enable formal verification.
- If a coverage fingerprint changes, review the diff since the last
  verification. Reconcile the model and traces with the implementation
  before recording the new fingerprint. Never refresh it just to pass.
- Keep ordinary assertions in mixed replay tests independent of Everystate.
  Keep dedicated model and fingerprint files out of the default
  [Vitest projects](vitest.config.ts). Register the affected files in the
  [component runner](test/support/verify-model.ts). Keep formal checks out
  of every CI workflow, including nightly runs.

### Browser coverage

- Before adding a scenario, name the user-visible defect the closest
  existing test would miss. Before removing one, compare the assertions
  and ask what could break without failing another test. A similar title,
  a long runtime or a history of passing runs is weak evidence of overlap.
- Put request-only cases in the HTTP suite. Use pure or headless tests for
  rules and draft values. Keep the browser interaction that proves the user
  can act on the result. For example, test the calendar editability rule
  with each kind of exception and open a representative read-only event
  in the app.
- Assert the outcome a user relies on. A heading can match the expected
  font size and still overlap a button. Check that the label fits and
  the button remains reachable.
- Extend an existing flow when it reaches the same state. A second lost
  grocery reply belongs in the retry flow that already checks for duplicate
  items. Keep unrelated journeys isolated. Preserve distinct outcomes even
  when setup looks identical. During a stalled refresh, Calendar removes
  the completion button while Today disables it. Each needs a working retry.
- Keep positive controls that make a negative assertion meaningful. A
  disabled form can appear to block submission when the fixture cannot
  submit at all. Verify the enabled form works too.
- For a table of cases, pick examples that exercise different code paths,
  layout boundaries or user actions. When dimensions interact, start with
  representative pairs and include the tightest combination. Add a full
  product only for a documented interaction that needs it. Extra delays,
  fixture names and intermediate sizes need their own failure rationale.
- Choose a representative project for each flow. For every additional
  engine, viewport or store, identify the distinct failure it could catch.
  Keep regressions on the profile that exposed them. Preserve both engines
  for rendering and input differences, and both workerd stores for runtime
  behavior. Continue the visual review below at all affected sizes.
- Check [the current selectors](playwright.config.ts) and [tag table](docs/ci.md#adding-coverage).
  The quick matrix already selects both engines for ordinary specs.
  Use tags for extra viewports and to constrain native or fixed-size cases.
  Never replay UI workflows to test another database in CI.
  Avoid whole-file repeats for one case and extra size projects when a test
  sets its own viewport. Check the actual viewport, density and input mode.
- For repeated operations, choose enough cycles in quick CI to exercise
  the boundary, such as wrapping through every slide. Keep longer leak
  checks in the [full matrix](docs/ci.md#local-runs). When shortening a
  leak check, inject a temporary fault locally, confirm the shortened
  test catches it, then remove the fault and rerun. State which late
  failures only the longer run can catch.
- Quick CI discovers specs before sharding. Keep the timing estimates in
  `tools/ci/quick-shard-timings.json` separate from project selection.
  New files run automatically. When changing the shard plan, check that
  the union of shards matches the unsharded projects, files and test titles,
  with a warm-up per component shard. See [CI coverage](docs/ci.md).
- Wait for observable state. Keep real timing where timing is the behavior.
  Investigate failures before changing waits. Preserve isolation, failure
  traces, accessibility checks and model invariants. Never meet the time
  goal by weakening assertions, hiding failures with retries or silently
  skipping coverage.

### CI cleanup plan

Keep feature changes scoped to their own coverage. For a coverage audit,
use the following steps.

1. **Compare what the tests prove.** Record the base SHA and check recent
   failures on the affected profiles. Keep distinct cases, fold related
   assertions into one flow, move checks to a lower layer or retire a
   low-value assertion. Run any replacement before removing the original.
   In the PR, point to the surviving test or explain what will go untested
   and why that risk is acceptable.
2. **Verify the selection.** Compare Playwright `--list --reporter=list`
   before and after by project, file and full title. Cover quick and full
   app and component runs, the static workbench and both workerd stores.
   Check that every retained browser scenario still runs in quick CI.
   Run the affected cases on their retained profiles to catch runtime skips.
   Report unique scenarios separately from executions across projects.
3. **Measure the result.** Compare Check and E2E on each head SHA. Report
   elapsed time including queueing, the last job to finish and total
   runner-minutes separately from test counts. A smaller suite can take
   longer. Use [multiple runs](docs/ci.md#measuring-reliability) before
   claiming a speedup. Track first-attempt failures, retries and cancellations
   separately.
4. **Validate infrastructure changes independently.** Hold coverage fixed
   when comparing runners, shards or setup costs. Check for leaked state
   before sharing setup. Require a green full run before moving coverage
   to nightly only. Restore any profile that catches a missed regression
   and update [CI coverage](docs/ci.md) when selection rules change.

For parallel cleanup, give each assignment disjoint files and one measurable
outcome. One owner integrates changes to workflow files, test selectors and
shared fixtures. Feature assignments should send that owner any required
selector changes. Each handoff includes the base SHA, tests run, before and
after results, and remaining coverage gaps.

## Visual review for UI changes

Before marking a PR ready, open screenshots from a local server at actual
size and watch the changed flows. Look again at the Preview screenshots
before merge. A control can fit its box and still look crowded.
Review the component in its story when available **and** in the app. A
page override can squeeze a well-spaced picker, and a tablet card can be
narrower than a phone screen.

- **Check the tightest fit.** Use the affected [viewports](e2e/support/viewports.ts)
  and include 320px for phone layouts. Try both sides of a breakpoint,
  light and dark themes, and realistic short, long and repeated labels.
  Exercise relevant empty, loading, error and conflict states with demo data.
- **Inspect the narrowest row.** Compare a short name and a long one with
  icons, drag handles and actions present. Check that “Edit meal” stays
  readable beside a long recipe name and that tapping either end of the
  label activates the button. Check for overlap inside the row. A completion
  button can cover a task title even when the page has no horizontal overflow.
- **Look at the space around the content.** Compare visible space above and
  below dates and labels, including single lines inside wrapping buttons.
  Give text room at the end of a pill even when an avatar sits close to the
  other edge. Compare related controls against their Orchard defaults.
- **Reflow before shrinking.** Preserve Orchard touch targets (44px, 56px
  on the wall). Keep times with their AM or PM, avoid splitting ordinary
  words, and separate adjacent navigation labels. Move related actions
  together so Save stays beside Close. When a switcher wraps, balance its
  rows so one option alone doesn't look more important than its peers.
- **Try touch and keyboard.** Check that the primary action stands out,
  selected and disabled states are distinct, and focus stays visible after
  a live update. Keep fields and actions reachable when a sticky bar, dialog
  or on-screen keyboard takes up space.
- **Trace and recheck.** Compare the shared styles with the page overrides.
  Fix the layer responsible and recheck other consumers of shared changes.
  For repeatable layout failures, add a focused case or assertion for the
  broken behavior, such as a label overlapping its move buttons.

In the PR's `## Verification`, point out the tightest case and what you
checked. For visual fixes, show the same example before and after at the
same size. Fix visible regressions, recapture the affected states and
state any gaps in coverage before marking ready.

## DevTools

`pnpm dev` starts the Effect UI DevTools on http://127.0.0.1:4774, with an MCP
server at `/mcp`, registered as `effect-ui` in `.mcp.json`. Agents can use it
to read the message log and dispatch messages to the running app, including
the workbench cases. The `fields` set in `apps/web/vite.config.ts` show on
timeline rows and can be used to filter entries.
