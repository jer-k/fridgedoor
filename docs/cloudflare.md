# Deploy fridgedoor on Cloudflare

## One-time Cloudflare setup

1. Enable Zero Trust in the Cloudflare account that hosts the workbench.
   Configure a household login method such as One-time PIN. Sign in with
   `pnpm alchemy profile edit --add Cloudflare` using a profile that can
   manage Workers, Durable Objects, and Access applications. The Postgres
   store also requires Hyperdrive permissions.
2. In the Cloudflare dashboard, go to **Zero Trust → Access controls → Policies**
   and select **Add a policy**. Name it `fridgedoor-household`, choose **Allow**,
   choose a session duration, and add an **Include** rule with the **Emails**
   selector and the allowed household addresses. Save the policy.
   [Cloudflare's reusable policy setup](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/policy-management/)
3. Retrieve the policy UUID once. Set `CLOUDFLARE_ACCOUNT_ID` and supply
   `CLOUDFLARE_API_TOKEN` with **Access: Apps and Policies Read** permission
   through your local secret manager. This command prints only the UUID.
   Increment the `page` parameter if the policy is on a later page.
   [Cloudflare's list policies API](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/policies/methods/list/)

   ```sh
   curl --fail --silent --show-error \
     -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
     "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/access/policies?per_page=1000&page=1" |
     jq -er '[.result[] | select(.name == "fridgedoor-household" and .decision == "allow") | .id]
       | if length == 1 then .[0] else error("Expected one matching Allow policy") end'
   ```

4. Set the deployment environment values below. Use the same policy UUID for
   every stage. Manage household membership in the shared policy in Cloudflare.

| Variable                       | Value                                                                |
| ------------------------------ | -------------------------------------------------------------------- |
| `FRIDGEDOOR_WORKERS_SUBDOMAIN` | The account's existing workers.dev subdomain, without `.workers.dev` |
| `FRIDGEDOOR_ACCESS_TEAM`       | The Zero Trust team name, without `.cloudflareaccess.com`            |
| `FRIDGEDOOR_ACCESS_POLICY_ID`  | The UUID of the reusable household Allow policy                      |
| `FRIDGEDOOR_STORE`             | `do-sqlite` by default, or `hyperdrive`                              |

## Deploy a stage

Run `pnpm app:deploy --stage prod`. The app uses the workbench account's
workers.dev subdomain. The production Worker is `fridgedoor` and every other
stage uses `fridgedoor-<stage>`. Stage names are 1–52 characters and may
contain lowercase ASCII letters, digits, and hyphens. Start and end with a
letter or digit. The workbench reserves `workbench` and `workbench-*`.
Stages such as `staging` and `pr-42` each get their own Worker, Access
application, and Durable Object namespace. `pnpm app:destroy --stage staging`
tears down that stage and can remove its Durable Object data.

Each stage's hostname-based Access application links to the reusable Allow
policy by UUID. The Worker verifies the signed Access JWT against the team's
public keys, the application audience, and the token expiration before
serving the SPA or API. Preview and version URLs are disabled by the stack.
After the first deploy, confirm the exact hostname in Zero Trust → Access →
Applications, check Workers & Pages → your Worker → Settings → Domains & Routes
for the disabled version URLs, and sign in from a private window. A request
without a valid sign-in should receive an Access challenge or a refusal.
See [Cloudflare's Access configuration guide](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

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
and binds its connection string to the household Durable Object. Use a separate
database per stage. Switching stores selects a different data store, so plan
any data transfer separately.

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
the client secret as a Worker secret. Register the stage's HTTPS callback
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

A fresh Durable Object SQLite database in a local or preview stage starts
with sample members and chores, including when you use `pnpm dev:cloudflare`.
Set `FRIDGEDOOR_DEMO_DATA=false` to start with an empty household. Hyperdrive
defaults to an empty household on every stage because its connection can
point to a database shared by several stages. Set `FRIDGEDOOR_DEMO_DATA=true`
to seed a fresh Hyperdrive database dedicated to a local or preview stage.
The smoke test’s `e2e` stage always starts empty. The `prod` stage always
starts without demo data and rejects `FRIDGEDOOR_DEMO_DATA=true`.

Set `FRIDGEDOOR_DEMO_TIME_ZONE` to choose the IANA time zone used for sample
dates and timed chores. It defaults to `America/Los_Angeles`. The first
startup records the decision in the database, and subsequent startups keep
its household data.
