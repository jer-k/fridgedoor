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
- Quick CI requests 19 jobs across Check and E2E. Check groups static checks
  with unit and UI tests, and Storybook packaging with accessibility. The
  database and Docker jobs stay separate. Preview deployment can add one
  job on a ready PR. Two simultaneous PRs can use up to 40 slots before
  any other workflows are counted.
- Quick app jobs run three Chromium shards with four workers each and seven
  WebKit shards with three workers each. Four concurrent WebKit app tests
  on one hosted runner slowed down multi-page flows enough to time out.
- Quick components use one Chromium and two WebKit shards with four workers
  each. Each shard builds a base-only workbench with opt-in themes and opens
  one case before assertions begin. The first Chromium shard also tests the
  public themed workbench with a separate build and failure report.
- The `emptyHousehold` fixture reuses loaded server modules for at most 20
  households in one worker. It closes the page and server scope between tests.
  Each case has its own listener and database. Custom server options keep
  one process per household.
- Two independent jobs start the app and MCP Workers, one on Durable Object
  SQLite and one on Hyperdrive Postgres. They exercise requests directly,
  including the admin write guard, ordered roster cases, static serving and
  an MCP write read back through the app API. Neither job needs a browser.
- The full E2E matrix runs nightly at 09:23 UTC and from **Actions → E2E →
  Run workflow**. It expands both engines to all supported app and workbench
  viewports. Each engine uses ten app and five component shards with
  Playwright’s native sharding and two workers per shard. Cases that set their own size
  or require a specific input device keep the same profiles. CI covers both
  SQL dialects through the server, calendar and workerd jobs on every run.

## Local formal verification

Formal verification runs only during work on the affected component.
Use the name from `.agents/skills/verify-<component>/SKILL.md`. For example,
`pnpm verify:model sync-scheduler` runs the scheduler searches, injected
faults, coverage fingerprint and implementation replays. The
[runner](../test/support/verify-model.ts) requires one component and
rejects CI runs. See the [development guidance](../AGENTS.md#formal-verification-during-development).

The default Vitest projects exclude dedicated model and fingerprint tests.
Mixed replay tests still check real stores, HTTP handlers and UI in
`pnpm test`, `pnpm check`, `pnpm verify` and CI. Only the component command
compares their traces with the formal model.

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

The [guide tests](../e2e/storybook/guides.ts) open Foundations, Card and
Segmented control at 320px and at wall size. They follow a Foundations section link,
change component presets, check the layout and run axe on each guide, including
its prose.

The story tests read the same axe results shown in Storybook’s **Accessibility**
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

Use `@fixed-app` only when every page under test gets an explicit size
before navigation. A second tab can still inherit its project viewport.
Keep any profile that exposed a regression, even if the test resizes later.
For a gesture that depends on several inputs arriving in one burst, pause
the page clock while sending native inputs. Check the live movement before
resuming time, then assert the final state after the gesture ends.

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
E2E_MATRIX=quick E2E_SUITE=app pnpm test:e2e --workers=4
E2E_MATRIX=quick E2E_SUITE=components pnpm test:e2e --workers=4
```

Quick runs check carousel node identity and selection flags over 24 rotations
(four trips through all six slides). They compare lightbox node and listener
counts after 12 open and close cycles following four warm-ups. Full runs
keep 504 rotations and 200 cycles to catch problems that build up later.
To run both extended checks locally, leave `E2E_MATRIX` unset and run
`E2E_SUITE=components pnpm test:e2e --grep "model-driven flags|listener counts flat"`.

Append `--list --reporter=list` to compare selection before and after a
change. To reproduce a full WebKit app shard, use
`E2E_SUITE=app pnpm test:e2e --project 'webkit / *' --workers=2 --shard 1/10`.
For quick CI use the same shard count as [the workflow](../.github/workflows/e2e.yml).

```sh
E2E_MATRIX=quick E2E_SUITE=app node tools/ci/quick-shard.ts webkit 1/7
E2E_MATRIX=quick E2E_SUITE=components node tools/ci/quick-shard.ts chromium 1/1 --list
```

The [quick planner](../tools/ci/quick-shard.ts) lists the selected projects
and groups each spec’s cases together. It assigns the longest estimated file
first to the shard with the least work. Unknown files start at three seconds
per case. Append `--list` to inspect the final JSON selection with dependencies.
To refresh [timings](../tools/ci/quick-shard-timings.json), use multiple
quick runs where every shard for the suite and engine passed on the first
attempt. Match project, path and full title against the retained selection.
For each file, divide summed passing milliseconds by selected cases,
including runtime skips. Omit warm-ups. Average across runs and record the
source IDs. Replay the old and new assignments on each sample before
changing weights. These estimates measure worker time. Confirm the effect
on elapsed time in CI.

## Measuring reliability

Sample 30 distinct PR heads and seven scheduled runs after a matrix change.
Pair Check and E2E by head SHA. Count first-attempt failures, cancellations
and retries separately. For successful pairs measure from push to the later
result, including queue time. If only workflow timestamps are available,
label the interval from the earlier workflow creation as a lower bound.
Report the median and 95th percentile, flag overlapping PRs, and inspect
queue time, setup, slowest shard and total runner-minutes on overruns.
Aim for a median under four minutes and a 95th percentile under five.
Track nightly completion separately and investigate any failure that quick
coverage missed.
