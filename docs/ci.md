# Continuous integration

The PR goal is five minutes from push to the final required result, including
queue time. Job timeouts are separate safeguards. A slow run should leave
enough time for a failure report. Browser shards stop after 15 minutes
inside a 20-minute job so Playwright can save traces and upload the report.
A newer push cancels superseded checks on its PR or on main. Scheduled and
manual E2E runs have separate concurrency groups. Deployment still queues
each main revision.

## Which tests run

- Check runs formatting, lint, type checks, Effect diagnostics, the Storybook
  package and accessibility tests and a Docker smoke test.
  Vitest runs two groups in parallel. The server and calendar job sets
  `TEST_DATABASE_URL` to exercise SQLite and Postgres. The unit and UI job
  runs the remaining CI projects. Keep SQL and HTTP replays in the database
  projects.
  The MCP package checks that every API endpoint has a tool or a documented
  exclusion. The server integration exercises MCP tools against the real
  HTTP API on both databases.
- The Vitest projects `@fridgedoor/web-ui`, `@fridgedoor/components-ui` and
  `@fridgedoor/calendar-ui` run headless Effect UI tests in threads that
  reuse imported modules across files. DOM tests (including files that mix
  DOM and headless tests), server tests and SQL tests keep file isolation.
  The setup guard rejects DOM tests in the headless projects, so add new DOM
  files to the headless UI glob exclusions in `vitest.config.ts` to keep them isolated.
- Use `pnpm exec vitest list --staticParse=false` to audit registered tests.
  Static parsing misses cases that Oxlint's RuleTester registers at runtime.
  The vendored spacing CLI probe runs assertions at startup. A named Vitest
  test runs it with Node so an empty suite still fails locally and in CI.
- On pull requests and pushes to main, E2E runs browser tests on Node
  SQLite. Chromium covers the phone app and portrait tablet workbench.
  WebKit covers the wall. Tags below select additional profiles, including
  both landscape theme checks. Each engine installs only its own browser.
  The [calendar provider harness](calendar-provider-testing.md) runs in the
  app suite and also supports standalone verification with disposable Postgres.
- Quick app jobs use five Chromium and ten WebKit shards with two workers
  each. WebKit has more tagged cases and longer browser interactions. The
  live workbench uses five shards per engine. Each starts Vite and warms
  one case before assertions begin. A separate job builds and tests the
  static workbench once.
- Two independent jobs start the app and MCP Workers, one on Durable Object
  SQLite and one on Hyperdrive Postgres. They exercise requests directly,
  including the admin write guard, ordered roster cases, static serving and
  an MCP write read back through the app API. Neither job needs a browser.
- The full E2E matrix runs nightly at 09:23 UTC and from **Actions → E2E →
  Run workflow**. It expands both engines to all supported app and workbench
  viewports, with ten app shards per engine. Cases that set their own size
  or require a specific input device keep the same profiles. CI covers both
  SQL dialects through the server, calendar and workerd jobs on every run.

## Local formal verification

With `CI=true`, [Vitest](../vitest.config.ts) leaves out the
`fridgedoor-models` project, including exhaustive searches, injected faults
and coverage fingerprints. Mixed replay tests still exercise the real
stores, HTTP handlers and UI. They run their direct assertions and leave
the Everystate trace comparison to local development. No scheduled or
manual workflow runs formal verification.

When changing a covered component, follow the
[development guidance](../AGENTS.md#formal-verification-during-development)
with `CI` unset. Run the affected skill's commands to include implementation
replays. For example, `pnpm test --run apps/server/test/feeds/sync-scheduler`
runs the scheduler model and its play tests. To run only the dedicated
model and fingerprint files across the repository, use
`pnpm test --run --project=fridgedoor-models`. A local `pnpm check` includes
the full Vitest suite by default.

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

Tag the test title only when the browser or device changes what it proves.
A regression should run on the profile that exposed it. If the failure is
about transactions, retries or conflicts, extend the direct API or store
suite. Cover response order with controlled reads and a test clock. Keep
visible layout, real input, focus and cross-device wiring in Playwright.

| Tag                | Selection                                                                    |
| ------------------ | ---------------------------------------------------------------------------- |
| `@landscape`       | Add both landscape tablets in quick CI                                       |
| `@tablet`          | Add WebKit tablet portrait in quick CI                                       |
| `@chromium-tablet` | Add Chromium tablet portrait in quick CI                                     |
| `@phone`           | Add WebKit phone in quick app CI                                             |
| `@native-tablet`   | Run only on Chromium tablet portrait for CDP touch                           |
| `@fixed-app`       | App sets its own size. Run only on Chromium phone and WebKit wall            |
| `@fixed-workbench` | Case sets its own size. Run only on Chromium tablet portrait and WebKit wall |

## Local runs

`pnpm verify` runs the full matrix by default. To match CI, leave
`TEST_DATABASE_URL` unset for browser runs. A configured Node Postgres
database is still available for local diagnosis. Use only disposable
databases. For the second Worker run, set the [Hyperdrive test
settings](cloudflare.md) before running the cloudflare command.

```sh
pnpm build
E2E_SUITE=cloudflare pnpm test:e2e --workers=2
E2E_SUITE=static pnpm test:e2e --workers=2
E2E_MATRIX=quick E2E_SUITE=app pnpm test:e2e --workers=2
E2E_MATRIX=quick E2E_SUITE=components pnpm test:e2e --workers=2
```

Append `--list --reporter=list` to compare selection before and after a
change. To reproduce one WebKit app shard, append
`--project 'webkit / *' --shard 1/10`. Use the same project and total as
[the workflow](../.github/workflows/e2e.yml). Check actual results for
runtime skips and keep traces for failures. When tuning shards, measure
push to last result, queue, setup, slowest shard and summed job minutes.
Count failures and cancellations separately from successful timings.
