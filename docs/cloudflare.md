# Deploy fridgedoor on Cloudflare

The `main` stage serves what's on main at
`https://fridgedoor.<subdomain>.workers.dev`. Each same-repository PR gets a
named [Worker Preview](https://developers.cloudflare.com/workers/previews/)
at `https://pr-<number>-fridgedoor.<subdomain>.workers.dev`. A Preview has its
own code, SPA assets, variables, and household Durable Object namespace.
Redeploying a Preview keeps its data. Deleting it removes its Durable Object
storage. GitHub publishes the app, MCP and Storybook Preview URLs and the commit
in one PR comment and updates it after cleanup. Previews deploy once a PR is
ready for review. Drafts and PRs that change only tests or docs
[get none](ci.md#which-prs-get-a-preview).

Storybook uses an assets-only Worker in the `fridgedoor-storybook` Alchemy
stack. The base serves `https://fridgedoor-storybook.<subdomain>.workers.dev`.
Each same-repository PR gets a named Preview at
`https://pr-<number>-fridgedoor-storybook.<subdomain>.workers.dev`.
The workflow checks that the Preview serves a populated `index.json` before
adding its link and removes the Preview when the PR closes.

The [MCP server](mcp.md) uses a separate `fridgedoor-mcp` Alchemy stack.
Its base endpoint is `https://fridgedoor-mcp.<subdomain>.workers.dev/mcp`
and a PR gets `https://pr-<number>-fridgedoor-mcp.<subdomain>.workers.dev/mcp`.
Each MCP stage sends HTTP requests to its corresponding app stage. The PR
workflow deploys MCP after the app and verifies routing by creating a
temporary member through the app Preview, reading it through MCP, and
deleting it through the app Preview. When the PR closes, the workflow
removes the MCP Preview. It uses the PR head's MCP stack if the default
branch lacks that stack.

## Public deployments

Anyone with a deployment URL can read and change its data through the app
or API and through MCP. PR Previews explicitly enable the [open admin demo](admin.md)
independently of data seeding. Use only synthetic data. The public workflows
supply no administrator credentials. Alchemy rejects administrator credentials
on every deployed stage, including manual deployments of the base Worker.
The supplied stack always publishes public URLs. Use private Node or
[Docker](docker.md) on a trusted network for a real household.

The app stack reads the shell over the optional project `.env` file.
An exported blank overrides a value in that file. Select the Alchemy
profile with `--profile` or an exported `ALCHEMY_PROFILE`. The app stack
ignores that key in `.env`, so check the target account before deploying
or destroying a stage. Alchemy rejects `--env-file` with this explicit
provider list.

For local development use synthetic credentials only. Set both or neither. Empty or
partial input stops local startup. Local state may retain secrets in
recoverable form. The local E2E stage ignores operator credentials and
explicitly opens a synthetic admin demo.

## Trust model

Same-repository PR code runs with the Cloudflare deployment token. Anyone
who can push branches to this repository is trusted to use the token's
permissions. PRs from forks are skipped. For stricter isolation, use a
separate Cloudflare account for Previews with its own base Worker and token.

## One-time setup

1. Create an account-owned Cloudflare API token for the account that hosts
   the app, MCP and Storybook. The account needs an existing `workers.dev` subdomain.
   Give the token these permissions.

   | Permission    | Level | Scope                       | Used for                                                                                                                                                                                                      |
   | ------------- | ----- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Workers       | Admin | All Workers (product scope) | Create the base Worker, create and delete Previews, deploy assets, configure `workers.dev`, discover Durable Object namespaces, and run Alchemy's state-store Worker. Editor cannot create or delete Workers. |
   | Secrets Store | Edit  | Account                     | List and create the store and secrets that Alchemy uses for remote state.                                                                                                                                     |
   | Hyperdrive    | Edit  | Account                     | Manage the Hyperdrive connection. Add this only if the base uses `FRIDGEDOOR_STORE=hyperdrive`.                                                                                                               |

   Workers Admin replaces the legacy Workers Scripts Edit permission, which
   maps only to Editor.

2. In GitHub under **Settings → Secrets and variables → Actions**, add the
   following repository settings. On the first deploy, Alchemy bootstraps
   the account's `alchemy-state-store` Worker if needed. Each stage has its
   own record in the shared remote state store.

   | Kind     | Name                           | Value                                        |
   | -------- | ------------------------------ | -------------------------------------------- |
   | Secret   | `CLOUDFLARE_API_TOKEN`         | The custom deployment token                  |
   | Secret   | `CLOUDFLARE_ACCOUNT_ID`        | The account ID                               |
   | Variable | `FRIDGEDOOR_WORKERS_SUBDOMAIN` | The account subdomain without `.workers.dev` |

3. Once the workflow is on `main`, open **Actions → Deploy main Worker →
   Run workflow** and select `main`, or push to `main`. This deploys all three
   base Workers with Preview URLs enabled. The `fridgedoor-storybook` and
   `fridgedoor-mcp` base Workers must each exist with Preview URLs enabled
   before their first PR Previews. You can create them with
   `pnpm storybook:deploy` and `pnpm mcp:deploy`. Subsequent pushes to
   `main` update all three bases.

Alchemy's pinned release uses the named Worker Preview API, which it
labels private beta. The base uses `workers.dev` with Preview URLs turned
on, because that one setting serves both named Previews and per-version URLs.
Everything is public either way. The Preview workflow waits for the new
Preview's `/api/health` before it comments. If the base exists and Preview lookup or creation reports an
unavailable endpoint, confirm that the account supports named Worker Previews.

## Main deployment settings

GitHub Actions owns the `main` stage. Configure these optional settings under
**Settings → Environments → main**. The workflow passes each setting to Alchemy
with the same name. With every setting unset, the base uses Durable Object
SQLite and seeds demo data on a fresh database. CI Previews always use Durable
Object SQLite and demo data.

| Kind     | Name                                    | Value or default                                         |
| -------- | --------------------------------------- | -------------------------------------------------------- |
| Variable | `FRIDGEDOOR_STORE`                      | `do-sqlite` by default. Use `hyperdrive` for Postgres.   |
| Variable | `FRIDGEDOOR_PG_HOST`                    | Required with Hyperdrive.                                |
| Variable | `FRIDGEDOOR_PG_PORT`                    | Defaults to `5432` with Hyperdrive.                      |
| Variable | `FRIDGEDOOR_PG_DATABASE`                | Required with Hyperdrive.                                |
| Variable | `FRIDGEDOOR_PG_USER`                    | Required with Hyperdrive.                                |
| Secret   | `FRIDGEDOOR_PG_PASSWORD`                | Required with Hyperdrive.                                |
| Variable | `FRIDGEDOOR_DEMO_DATA`                  | `true` for SQLite and `false` for Hyperdrive by default. |
| Variable | `FRIDGEDOOR_DEMO_TIME_ZONE`             | Defaults to `America/Los_Angeles`.                       |
| Variable | `GOOGLE_CLIENT_ID`                      | OAuth client ID for Google Calendar.                     |
| Secret   | `GOOGLE_CLIENT_SECRET`                  | OAuth client secret for Google Calendar.                 |
| Variable | `GOOGLE_REDIRECT_URI`                   | HTTPS callback URL for Google Calendar.                  |
| Variable | `CALENDAR_TABLE_PREFIX`                 | Defaults to `calendar_`.                                 |
| Variable | `CALENDAR_ICS_MAX_BYTES`                | Defaults to 10 MiB.                                      |
| Variable | `CALENDAR_ICS_TIMEOUT_MS`               | Defaults to 20,000 ms.                                   |
| Variable | `CALENDAR_ICS_POLL_INTERVAL_SECONDS`    | Defaults to 900 seconds.                                 |
| Variable | `CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS` | Defaults to 300 seconds.                                 |
| Variable | `CALENDAR_CALDAV_POLL_INTERVAL_SECONDS` | Defaults to 300 seconds.                                 |

## Deploy or clean up by hand

Use the **Deploy main Worker** workflow for base changes. If you run
`pnpm app:deploy` by hand, use the same settings as the `main` GitHub
environment. The next successful CI deploy reapplies those settings.

Use the same Cloudflare account as CI. For environment authentication, load
the two secrets above into your environment and set `CI=true`. To use an
interactive Alchemy profile instead, sign in once with
`pnpm alchemy profile edit --add Cloudflare`. Alchemy keeps deployment
state in Cloudflare and can discover the account's workers.dev subdomain
for local deploy commands.
The GitHub workflows pass the repository variable as Alchemy's
`CLOUDFLARE_WORKERS_SUBDOMAIN` override. Set that value for MCP deploys
and cleanup so the MCP stack can derive the app API origin. MCP Preview
stages use the `pr-N` form.

```sh
pnpm app:preview --stage pr-42
pnpm app:destroy --stage pr-42
pnpm mcp:deploy
pnpm mcp:preview --stage pr-42
pnpm mcp:destroy --stage pr-42
pnpm storybook:preview --stage pr-42
pnpm storybook:destroy --stage pr-42
```

Use a lowercase Preview name of at most 52 characters for the app or 42
for Storybook. Start with a letter, end with a letter or digit, and use
only letters, digits, and hyphens.
`main` identifies the base stage. GitHub queues Preview operations per PR.
Queued deploys skip superseded commits and closed PRs. Cleanup for a closed
PR waits for any in-progress deploy. Cleanup uses the Preview's
recorded ID in its own stage and leaves the base Worker available. If a deploy
is interrupted before Alchemy saves the Preview ID, check the Worker's **Previews** tab for an orphan with the matching PR name
and delete it there.

The app uses the `fridgedoor-app` Alchemy state namespace. If the account
already has a `fridgedoor` Worker from the previous stack, resolve ownership
and back up any required household data before the first base deployment.
The old standalone stages require a separate migration or retirement.

## Database and configuration

The first API request initializes the household Durable Object and waits for
the app and calendar migrations. DO SQLite uses the full DurableObjectStorage
binding. The shared `effect/sql` migrator runs through the client's storage
transactions. The adapter-specific `SqliteMigrator` delegates to the same
shared migrator and uses the same loader.

To deploy on Hyperdrive, set `FRIDGEDOOR_STORE=hyperdrive` and supply
`FRIDGEDOOR_PG_HOST`, `FRIDGEDOOR_PG_PORT` (defaults to 5432),
`FRIDGEDOOR_PG_DATABASE`, `FRIDGEDOOR_PG_USER` and
`FRIDGEDOOR_PG_PASSWORD`. Supply the password through your deploy environment's
secret manager. The stack creates a Hyperdrive connection with caching disabled
and binds its connection string to the household Durable Object. A connection
per stage only isolates data if each stage points to a separate Postgres
database. Preview deletion removes the stage's Hyperdrive connection and leaves
Postgres rows in the origin database. CI Previews use Durable Object SQLite.
Switching stores selects a different data store, so plan any data transfer
separately.

The Worker uses the `2026-10-26` compatibility date with `nodejs_compat` and
`enable_request_signal`. Invocation logging is disabled to keep OAuth callback
query parameters out of Worker logs.
Each Durable Object alarm runs at most one due poll to bound memory use and
outbound connections. It waits for the poll to finish before rescheduling
from the earliest pending attempt, so a slow feed delays the next alarm.
When the next attempt is overdue, the alarm is scheduled one second ahead.
An unexpected poll failure delays the affected calendar by one minute.
A failed schedule query supplies a retry time one minute later
for that source. The alarm logs unexpected polling failures and still
reschedules. If calculating the next alarm fails unexpectedly, it logs a warning
and schedules a retry in one minute.

Local Hyperdrive connects directly to its development origin and uses plaintext
on the local link. Live Hyperdrive pooling and origin TLS require validation at
first deployment.
See [Cloudflare's PostgreSQL driver guidance](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/).

Optional Worker bindings come from the deployment environment.
`CALENDAR_TABLE_PREFIX`, `CALENDAR_ICS_MAX_BYTES`,
`CALENDAR_ICS_TIMEOUT_MS`, and the three calendar polling intervals use the
same defaults as Node. For Google Calendar, supply `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` for that stage. Alchemy binds
the client secret as a Worker secret. Alchemy creates Previews with
`ignoreBaseConfig: true` and sends the stage's bindings explicitly. Use separate
test OAuth credentials for Previews. Register the stage's HTTPS callback
`/api/google/oauth/callback` in Google's OAuth configuration. If the Durable
Object restarts mid-sign-in, start the authorization again.

## Local development and limits

`pnpm dev:cloudflare` builds the SPA and starts local workerd at
`http://127.0.0.1:1337`. It uses local Alchemy state. Set
`FRIDGEDOOR_DEV_PORT` to choose a different port. To test Hyperdrive, use the
same database settings and point them at a local Postgres instance, such as
`docker compose up -d postgres`.
Workerd uses its local Hyperdrive binding for that connection. The gitignored
`.alchemy/` directory stores any `GOOGLE_CLIENT_SECRET` or
`FRIDGEDOOR_PG_PASSWORD` supplied to `pnpm dev:cloudflare` in recoverable
form. Use development-only credentials locally.

Run `pnpm build` followed by `E2E_SUITE=cloudflare pnpm test:e2e` to start an
isolated local stage and exercise static serving, health, and task transactions.
Set the Hyperdrive environment variables to run the same test against Postgres.
CI runs both variants in the app matrix. The SQLite job uses Durable Object
SQLite. The Postgres job uses Hyperdrive with a separate database on the job's
Postgres service. Both jobs use local Alchemy state and an isolated
`ALCHEMY_HOME`, and require no Cloudflare credentials.

The Worker checks each feed destination for literal private and special-use IP
addresses and local hostnames. It uses Workers' public fetch networking and
does not resolve DNS itself. Private LAN and Tailscale feeds require a future
Workers VPC or Tunnel configuration. For those feeds today, use Node with its
host and CIDR allowlist.

## Demo household

A fresh Durable Object SQLite database in local dev, `main`, or a Preview starts
with sample members, chores and calendars, including when you use
`pnpm dev:cloudflare`.
Set `FRIDGEDOOR_DEMO_DATA=false` to start with an empty household. Hyperdrive
defaults to an empty household on every stage because its connection can
point to a database shared by several stages. Set `FRIDGEDOOR_DEMO_DATA=true`
to seed a fresh Hyperdrive database dedicated to that stage.
The smoke test's `e2e` stage always starts empty.

Set `FRIDGEDOOR_DEMO_TIME_ZONE` to choose the IANA time zone used for sample
dates, timed chores and calendar events. It defaults to `America/Los_Angeles`. The first
startup records the decision in the database, and subsequent startups keep
its household data.

### Google test calendar in public demos

The long-lived `main` demo and fresh `pr-<number>` demos include
**Google test · snapshot**.
The copy contains 43 weekly series and 18 single events, or 792 occurrences
from December 25, 2026 through April 29, 2027. Times follow Los Angeles,
including the March clock change. Open the sample week at
`/calendar?date=2027-03-13&calendarView=week`
on either host to see the overnight campout.

On startup, the deployed `main` Worker can add the missing snapshot to
an older demo, including one that predates calendar seeding. This requires
demo data to be enabled, a prior initialization marker and at least one
original demo member and one original demo chore. It preserves existing
calendars and edits, skips a calendar with the same ID and never restores
the rest of the demo. PR Previews still seed only on first use.

The Preview, API and MCP tools are public. The seed contains only reviewed
fictional titles, locations, times and weekly counts. It uses local IDs.
There is no Google account, refresh token, live polling or write access.
Changes on Google stay private until someone reviews and updates the sample
in `apps/server/src/preview-calendar.ts`. Keep account, organizer, attendee,
link and provider IDs out of that file. Existing databases keep their data.

For a local comparison, run Node against an empty disposable database with
`FRIDGEDOOR_DEMO_DATA=true` and `FRIDGEDOOR_PREVIEW_CALENDAR=true`.
The local Worker and smoke test omit the copy.
