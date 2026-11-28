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
- **Effect UI** (`@effect/ui`, `@effect/ui-kit`, `@effect/ui-devtools`) for
  the web app. It is an Elm-architecture framework, experimental and changing
  daily. **Before writing UI code, read
  `apps/web/node_modules/@effect/ui/AGENTS.md`** (the guide for the exact
  snapshot installed) and the package sources beside it. ui-kit's headless
  components (Calendar, DatePicker, Dialog, Drawer, Tabs, SortableList,
  VirtualList, …) are documented in
  `apps/web/node_modules/@effect/ui-kit/README.md`.
- The **server** is an Effect `HttpApi` on Node 26, which runs the `.ts`
  sources directly by stripping types.
- The **database** is SQLite (`node:sqlite`) or Postgres, chosen at runtime by
  `DATABASE_URL`.

## Layout

```text
packages/calendar Calendar model, recurrence, series edits, ICS interchange and SQL store
packages/domain   Schemas, errors and the HttpApi contract (FridgedoorApi)
apps/server       HttpApi handlers, SqlClient layer, migrations
apps/web          Effect UI app (Vite)
```

- `@fridgedoor/domain` has no build step. Import it by subpath, as in
  `@fridgedoor/domain/Api`. It uses Effect and the pure calendar model. Keep it free of Node, DOM and UI code.
- In `apps/web`, follow Effect UI's "Organizing an app" section: `queries/`,
  `components/`, `pages/` mirroring URLs, and feature folders holding their
  own services and components. Commands live in the file of the component
  that runs them.

## Commands

Tooling is pinned in `mise.toml` (Node 26, pnpm 12). Run them from the repo root:

```sh
pnpm install
pnpm dev          # server on :3000 and Vite on :5173 (proxies /api)
pnpm check        # format check, lint, typecheck, Effect diagnostics, and tests
pnpm verify       # check, build, and run E2E
pnpm test:e2e     # Playwright against the existing production build
pnpm format       # write formatting with oxfmt
pnpm format:check # verify formatting with oxfmt
pnpm lint         # oxlint, including the anti-slop rules
pnpm typecheck    # TypeScript and strict Effect diagnostics across all project references
pnpm test         # Vitest (add --run for a single run)
```

Before you call work done, run `pnpm check`. Merging requires `pnpm verify`.

Run `pnpm dev:web` to browse component cases at http://localhost:5173/__workbench/.
Install E2E browsers with `pnpm exec playwright install chromium webkit`.
Set `PLAYWRIGHT_SKIP_WEBKIT=1` locally if the installed WebKit cannot launch.

## Conventions

- **Calendar library**: keep `packages/calendar` independent of fridgedoor and
  free of Node and UI APIs. The root and ICS exports are pure and use a plain
  JSON model. The `@fridgedoor/calendar/sql` subpath persists that model
  through Effect's `SqlClient`. SQL drivers belong to the server and may be
  used by the calendar package's integration tests.

- **Code quality**: `oxlint.config.ts` enables both the general and Effect
  anti-slop plugins. Their source, provenance and rule tests live in
  `tools/oxlint/anti-slop/`. Vitest runs the rule tests in the `anti-slop`
  project.

- **Database portability**: code outside `apps/server/src/Database.ts`
  depends only on `SqlClient`. Write SQL that runs on both SQLite and
  Postgres, and use `sql.onDialectOrElse` only where they truly differ.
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
- **Calendar API**: `CALENDAR_ICS_MAX_BYTES` controls the ICS upload limit in
  bytes (default 10 MiB). Occurrence queries accept up to 200 IDs per
  `calendars` or `members` filter. ICS import atomically upserts masters and
  merges detached overrides by recurrence key. Missing UIDs and override
  keys are retained. Detached-only imports preserve calendar metadata, and
  detached events without a master are stored standalone.
- **Effect UI naming**: follow the guide's naming table. Messages are past-tense
  facts (`ClickedAddChore`), not commands (`AddChore`). Components export
  `X` (Layers provided) and `XNoDeps` (for tests).
- **Tests**: put Effect UI tests next to the component (`X.story.test.ts`,
  `X.scene.test.ts`, `X.play.test.ts`) and keep workbench cases there too
  (`X.cases.ts`). Put server tests in `apps/server/test` and use `@effect/vitest`
  for UI and server tests. Put Playwright specs in `e2e/` and use role or text
  locators.
- **Devices**: design for touch first and large targets, readable from across
  a room. The UI must work in portrait and landscape, and be usable without a
  keyboard. The wall display runs unattended for days, so avoid memory leaks
  and keep Subscriptions gated on the Model.
- **Effect UI pin**: every `@effect/ui*` package comes from the same
  pkg.pr.new commit through the `catalog:` in `pnpm-workspace.yaml`. Bump
  every SHA together, then re-read the shipped `AGENTS.md` for API changes.

## DevTools

`pnpm dev` starts the Effect UI DevTools on http://127.0.0.1:4774, with an MCP
server at `/mcp`. Agents can use it to read the message log and dispatch
messages to the running app.
