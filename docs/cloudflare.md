# Deploy fridgedoor on Cloudflare

The `main` stage serves what's on main at
`https://fridgedoor.<subdomain>.workers.dev`. Each same-repository PR gets a
named [Worker Preview](https://developers.cloudflare.com/workers/previews/)
at `https://pr-<number>-fridgedoor.<subdomain>.workers.dev`. A Preview has its
own code, SPA assets, variables, and household Durable Object namespace.
Redeploying a Preview keeps its data. Deleting it removes its Durable Object
storage. GitHub publishes the stable URL and commit in one PR comment and
updates the comment after cleanup.

The base stage owns one self-hosted Access application. Alchemy enrolls the
Worker's immutable ID as both a `worker` and a `preview_worker` destination.
The application links to the reusable household Allow policy by UUID.
Previews reference the application's audience in the `main` stage's Alchemy
state. Both the base and Previews verify the signed Access JWT, issuer,
audience, and expiration before serving the SPA or API.
[Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)

## Trust model

Same-repository PR code runs with the Cloudflare deployment token, which can
edit the account's Workers and Access apps. Anyone who can push branches to
this repository is trusted with that access. PRs from forks are skipped. For
stricter isolation, use a separate Cloudflare account for Previews with its
own base Worker, Access app, and deployment token.

## One-time setup

1. Enable Zero Trust in the Cloudflare account that hosts the workbench.
   Set up a login method in **Zero Trust → Integrations → Identity providers**
   such as One-time PIN. Confirm that the account has a `workers.dev`
   subdomain in **Workers & Pages**.
2. In **Zero Trust → Access controls → Policies**, select **Add a policy**.
   Name it `fridgedoor-household`, set the action to **Allow**, and add an
   **Include** rule with the **Emails** selector and the allowed household
   addresses. Manage household membership here.
   [Reusable policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/policy-management/)
3. Get the policy UUID. Use the account ID and a temporary token with
   **Account → Access: Apps and Policies → Read**. Load both into the local
   environment through your secret manager. The following command prints
   only the matching UUID. Increment `page` if the policy is on a later page.
   [List reusable policies](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/policies/methods/list/)

   ```sh
   curl --fail --silent --show-error \
     -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
     "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/access/policies?per_page=1000&page=1" |
     jq -er '[.result[] | select(.name == "fridgedoor-household" and .decision == "allow") | .id]
       | if length == 1 then .[0] else error("Expected one matching Allow policy") end'
   ```

4. In **My Profile → API Tokens → Create Token → Create Custom Token**, scope
   the deployment token to the one account. Use these permissions for the
   pinned Alchemy provider. [Cloudflare API token permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

   | Scope   | Permission      | Level | Used for                                                                                                                                                                                               |
   | ------- | --------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | Account | Workers Scripts | Edit  | Worker and Preview uploads and deletion, asset uploads, Workers subdomain reads and script-level toggles, Durable Object class migrations and namespace discovery, state-store Worker and edge session |
   | Account | Access: Apps    | Edit  | Create, read, and update the self-hosted application and attach the existing policy                                                                                                                    |
   | Account | Secrets Store   | Edit  | Bootstrap the state store and bind its auth token in Alchemy's temporary edge worker on later runs                                                                                                     |
   | Account | Hyperdrive      | Edit  | Create, read, update, and delete a Hyperdrive connection when deploying with `FRIDGEDOOR_STORE=hyperdrive`                                                                                             |

   The supplied account ID removes the account discovery step in CI.
   **Account → Account Settings → Read** is useful for tooling that lists
   accounts, and the deployment workflows supply the ID directly. Workers
   Scripts covers both the workers.dev and Durable Object calls.
   [Workers subdomain API](https://developers.cloudflare.com/api/resources/workers/subresources/subdomains/methods/get/)
   · [Durable Object namespace API](https://developers.cloudflare.com/api/resources/durable_objects/subresources/namespaces/methods/list/)
   · [Access application API](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/create/)
   · [Secrets Store token permissions](https://developers.cloudflare.com/secrets-store/access-control/#api-token-permissions)

5. Set the following in GitHub under **Settings → Secrets and variables →
   Actions**. CI supplies the Cloudflare token and account ID directly to
   Alchemy's environment authentication. The first deploy bootstraps the
   account's `alchemy-state-store` Worker if needed. On later runners Alchemy
   uses a temporary Cloudflare edge session on that state-store Worker to read
   the state-store auth token from Secrets Store. All stages use the same
   remote state store, with a separate state record per stage.

   | Kind     | Name                           | Value                                                     |
   | -------- | ------------------------------ | --------------------------------------------------------- |
   | Secret   | `CLOUDFLARE_API_TOKEN`         | The custom deployment token                               |
   | Secret   | `CLOUDFLARE_ACCOUNT_ID`        | The account ID                                            |
   | Variable | `FRIDGEDOOR_WORKERS_SUBDOMAIN` | The existing account subdomain, without `.workers.dev`    |
   | Variable | `FRIDGEDOOR_ACCESS_TEAM`       | The Zero Trust team name, without `.cloudflareaccess.com` |
   | Variable | `FRIDGEDOOR_ACCESS_POLICY_ID`  | The reusable policy UUID from step 3                      |

6. Configure the [main deployment settings](#main-deployment-settings) if
   the base needs custom settings. Once the workflow is on `main`, use
   **Actions → Deploy main Worker →
   Run workflow** and select `main`. Wait for the base deploy before running
   a Preview. Subsequent pushes to `main` update the base. In **Zero Trust →
   Access controls → Applications**, confirm that the `fridgedoor`
   application covers the Worker and its Previews. Open the base and a PR
   Preview in a private window and confirm both prompt for sign-in and load
   the app once signed in. Verify the two households are independent.
7. The installed Alchemy release labels the Preview API private beta. If the
   first Preview fails during Preview lookup or creation, check that the base
   exists, the deployment token has the permissions above, and the Preview
   toggle is enabled in the Worker's **Domains** tab. If the **Previews** tab
   is unavailable and the API reports an unavailable or unsupported Preview
   endpoint, ask Cloudflare to confirm account access. Cloudflare allows
   100 Previews per Worker on free plans and 500 on paid plans, and evicts
   the least recently deployed Preview when it exceeds the limit.
   [Worker Previews limits](https://developers.cloudflare.com/workers/previews/#limits)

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

Use the same Cloudflare account and Access settings as CI. For environment
authentication, load the two secrets and the Access settings above into your
environment and set `CI=true`. Alchemy can discover the account's workers.dev
subdomain for local deploy commands. The GitHub workflows pass the repository
variable as Alchemy's `CLOUDFLARE_WORKERS_SUBDOMAIN` override.

```sh
pnpm app:preview --stage pr-42
pnpm app:destroy --stage pr-42
```

Use a lowercase Preview name of at most 52 characters. Start with a letter,
end with a letter or digit, and use only letters, digits, and hyphens.
`main` identifies the base stage. GitHub queues Preview operations per PR.
Queued deploys skip superseded commits and closed PRs. Cleanup for a closed
PR waits for any in-progress deploy. Cleanup uses the Preview's
recorded ID in its own stage and leaves the base Worker and Access application
available. If a deploy is interrupted before Alchemy saves the Preview ID,
check the Worker's **Previews** tab for an orphan with the matching PR name
and delete it there.

The app uses the `fridgedoor-app` Alchemy state namespace. If the account
already has a `fridgedoor` Worker from the previous stack, resolve ownership
and back up any required household data before the first base deployment.
The old standalone stages and hostname applications require a separate
migration or retirement.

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
Each Durable Object alarm runs the due polls and reschedules from the earliest
pending attempt. An unexpected poll failure delays the affected calendar by
one minute. A failed schedule query supplies a retry time one minute later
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
`http://127.0.0.1:1337`. It uses local Alchemy state and the stack supplies
the Access bypass only in dev mode. Set `FRIDGEDOOR_DEV_PORT` to choose a
different port. To test Hyperdrive, use the same database settings and point
them at a local Postgres instance, such as `docker compose up -d postgres`.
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
with sample members and chores, including when you use `pnpm dev:cloudflare`.
Set `FRIDGEDOOR_DEMO_DATA=false` to start with an empty household. Hyperdrive
defaults to an empty household on every stage because its connection can
point to a database shared by several stages. Set `FRIDGEDOOR_DEMO_DATA=true`
to seed a fresh Hyperdrive database dedicated to that stage.
The smoke test's `e2e` stage always starts empty.

Set `FRIDGEDOOR_DEMO_TIME_ZONE` to choose the IANA time zone used for sample
dates and timed chores. It defaults to `America/Los_Angeles`. The first
startup records the decision in the database, and subsequent startups keep
its household data.
