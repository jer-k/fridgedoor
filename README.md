# fridgedoor

A home calendar, planning and chores hub for the browser, phones, tablets and
wall-mounted displays. It is built with [Effect](https://effect.website) v4 and
[Effect UI](https://github.com/Effect-TS/ui).

## Getting started

```sh
mise install      # Node 26 + pnpm 12 (see mise.toml)
pnpm install
pnpm dev          # http://localhost:5173, also reachable on your LAN
```

The server stores data in SQLite at `apps/server/data/fridgedoor.db` by
default. Use `:memory:` for a temporary SQLite database. To develop against
local Postgres, run `docker compose up -d postgres`, then set
`DATABASE_URL=postgres://fridgedoor:fridgedoor@localhost:5432/fridgedoor`.
Use the same URL for `TEST_DATABASE_URL` to run the Postgres integration tests.

See `apps/server/.env.example` for the remaining server settings.
`CALENDAR_TABLE_PREFIX` names the calendar store tables and their migration
history. `CALENDAR_ICS_MAX_BYTES` limits ICS uploads in bytes and defaults
to 10 MiB.

## Code quality

Run `pnpm check` from the repo root before submitting changes. It runs
`pnpm format:check` (oxfmt), `pnpm lint` (oxlint), `pnpm typecheck` (TypeScript
and strict Effect diagnostics via Effect TSGo), and `pnpm test --run` (Vitest).
Use `pnpm format` to apply formatting. The general and Effect anti-slop rules
and their tests live in [tools/oxlint/anti-slop](tools/oxlint/anti-slop).

See [AGENTS.md](AGENTS.md) for the project layout, commands and conventions.

## License

[MIT](LICENSE)
