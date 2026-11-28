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
default. To use Postgres, set `DATABASE_URL` (see
`apps/server/.env.example`). `docker compose up -d postgres` starts one
locally.

## Code quality

Run `pnpm check` from the repo root before submitting changes. It runs
`pnpm format:check` (oxfmt), `pnpm lint` (oxlint), `pnpm typecheck` (TypeScript
and strict Effect diagnostics via Effect TSGo), and `pnpm test --run` (Vitest).
Use `pnpm format` to apply formatting. The general and Effect anti-slop rules
and their tests live in [tools/oxlint/anti-slop](tools/oxlint/anti-slop).

See [AGENTS.md](AGENTS.md) for the project layout, commands and conventions.

## License

[MIT](LICENSE)
