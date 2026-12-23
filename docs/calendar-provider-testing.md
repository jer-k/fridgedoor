# Credential-free calendar provider tests

From the repository root, build the web app and run the calendar suite.

```sh
pnpm --filter @fridgedoor/web build
E2E_SUITE=calendar pnpm test:e2e --workers=1
```

The suite starts a fresh Node household on a random IPv4 loopback port per
test. It runs the real HTTP API, scheduler, database and built Calendar UI,
with a fake provider and synthetic data. Each run gets a disposable SQLite
file. Two independent browser contexts observe the same changes without
reloading. No Vite or Cloudflare server is required.

The Google test connects using a synthetic refresh token, discovers and links
a calendar, and exercises a paged sync, event creation and deletion, a moved
and a cancelled occurrence, and recurrence across Los Angeles's spring
time change. It checks event revisions, read-only errors, failure and recovery
with expired tokens, and a scheduled update after reopening the household.
