# Continuous integration

The PR goal is five minutes from push to the final required result, including
queue time. Job timeouts are separate safeguards. A slow run should leave
enough time for a failure report.

## Which tests run

- Check runs formatting, lint, type checks, Effect diagnostics, the Storybook
  package and accessibility tests and a Docker smoke test. The Vitest job always supplies
  `TEST_DATABASE_URL`. Database suites register SQLite unconditionally and
  add Postgres when that variable is set. Keep testing each API over HTTP.
  The MCP package checks that every API endpoint has a tool or a documented
  exclusion. The server integration exercises MCP tools against the real
  HTTP API on both databases.
- The Vitest projects `@fridgedoor/web-ui`, `@fridgedoor/components-ui` and
  `@fridgedoor/calendar-ui` run headless Effect UI tests in threads that
  reuse imported modules across files. DOM tests (including files that mix
  DOM and headless tests), server tests and SQL tests keep file isolation.
  The setup guard rejects DOM tests in the headless projects, so add new DOM
  files to the headless UI glob exclusions in `vitest.config.ts` to keep them isolated.
- On pull requests and pushes to main, E2E runs the quick matrix. Chromium
  covers the phone app and portrait tablet workbench. WebKit covers the wall.
  Both also run the landscape theme checks. Chromium exercises the task spec
  on a portrait tablet for native touch on both databases. The static
  workbench runs once. The workerd suite runs on Durable Object SQLite and
  Hyperdrive Postgres, including the ordered roster cases. The smoke starts
  both Workers and checks that an MCP write is visible through the app API.
  The [calendar provider harness](calendar-provider-testing.md) runs in the SQLite
  app matrix and has a standalone run for disposable Postgres.
- Component projects depend on a warm-up that opens one workbench case per
  browser, so the server has compiled its modules before the first test. Each
  shard runs its own.
- The full E2E matrix runs nightly at 09:23 UTC and from **Actions → E2E →
  Run workflow**. It includes every supported project on both Node stores,
  all workbench sizes and both workerd stores. Use it before releases and
  for broad changes to storage, input handling or responsive layout.

## Which PRs get a Preview

`preview.yml` deploys the app, MCP and Storybook Previews when a
same-repository PR is ready for review, and again on each push after that.
It skips drafts, forks and PRs that change only tests or docs, because
Previews share Cloudflare's daily limits with the public demo. Tests and
docs are Markdown files, `*.test.ts` files and everything under `docs/`,
`e2e/`, `.agents/` or a `test/` directory. A changed `*.stories.ts` file
still gets a Preview, since it changes the deployed Storybook.

Closing a PR always runs the cleanup, even if it never had a Preview.
Converting a PR back to a draft keeps its Preview until the PR closes, but
later pushes don't update it. See [Preview verification](preview-verification.md).

## Storybook accessibility

Run `pnpm test:storybook` to build the static Storybook and check every story
in its index. Playwright opens each story in Chromium at 390×844 in light mode
and 1920×1080 in dark wall mode. Each browser prefers the opposite color
scheme to catch styles that ignore the Storybook theme. The suite also measures
the Carousel numbers against the canvas because axe can leave single digits
for manual review. Stories keep their own overrides and default args. New
stories join the suite automatically.

The tests read the same axe results shown in Storybook’s **Accessibility**
panel. A violation, render error or missing audit fails the test. Use
`pnpm test:storybook --grep task-board` to narrow a run. Open the local report
with `pnpm exec playwright show-report playwright-report/storybook` or download
the `storybook-accessibility` artifact from Check. Findings axe could not
resolve appear under **Needs manual review** in the test attachments.

New inconclusive findings fail CI. The [reviewed baseline](../e2e/storybook/reviewed-incomplete.json)
records the exact axe target arrays under each layout, story ID and rule.
Inspect changed targets even when the total count stays the same. Recheck
contrast against the rendered background whenever text or background colors,
images or gradients change. The selector can stay the same while the text
becomes unreadable. For a deferred ARIA reference, open the dialog and
verify its ID and focus return.

Fix defects first. If axe still cannot decide, add only the targets you
verified and include the evidence in the PR. Compare the Linux CI artifact
with the local report before removing entries. For example, axe can flag a
different calendar event on macOS and Linux. Keep both reviewed targets
until the finding is resolved on the platform that reported it. A missing
finding does not fail a run, and the baseline never excuses a violation.

Use `pnpm storybook` to inspect a reported element or try other Controls
presets. Exercise keyboard navigation, focus and interactive states separately.

## Adding coverage

Register new Node app files in `appSpecs` in [the Playwright config](../playwright.config.ts).
New cases in these files and the workbench run automatically in both engines.
Keep native input skips explicit. If a case only executes in a particular
project, ensure that project runs it in the quick matrix.

Use a tag at the end of a test title to repeat a regression on a specific
profile. Prefer a targeted repeat when an expanded run finds a real bug.

| Tag             | Additional quick coverage                                       |
| --------------- | --------------------------------------------------------------- |
| `@pg`           | Postgres, Chromium phone                                        |
| `@pg-tablet`    | Postgres, Chromium tablet portrait                              |
| `@pg-webkit`    | Postgres, WebKit tablet portrait                                |
| `@pg-landscape` | Postgres, Chromium tablet landscape                             |
| `@landscape`    | Both SQLite engines and Postgres Chromium on a landscape tablet |
| `@tablet`       | SQLite, WebKit tablet portrait                                  |
| `@phone`        | SQLite, WebKit phone                                            |

## Local runs

`pnpm verify` uses the full matrix by default with the configured store.
To reproduce the quick browser jobs, start without `TEST_DATABASE_URL` for
SQLite. For Postgres, use disposable databases and the [Hyperdrive test
settings](cloudflare.md). The smoke tests write data.

```sh
pnpm build
E2E_SUITE=cloudflare pnpm test:e2e
E2E_MATRIX=quick E2E_SUITE=app pnpm test:e2e --workers=2
E2E_MATRIX=quick E2E_SUITE=components pnpm test:e2e --workers=2
```

Append `--list --reporter=list` to check selection without launching browsers.
For a single shard, use the same project and shard arguments as
[the workflow](../.github/workflows/e2e.yml).
