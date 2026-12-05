# Server architecture

The Effect HttpApi, migrations, stores and feed polling logic live in
`apps/server/src`. The API layer takes the migrated database, feed HTTP client
and destination policy, and scheduler from its runtime. Shared stores use
`SqlClient`. App and calendar migrations have separate histories.

| Runtime            | Default store            | Alternative store           |
| ------------------ | ------------------------ | --------------------------- |
| Node 26            | SQLite via `node:sqlite` | Postgres via `DATABASE_URL` |
| Cloudflare Workers | Durable Object SQLite    | Postgres via Hyperdrive     |

Node adapters live in `apps/server/src/node`. Node serves the API and the built
SPA on one port. During development Vite serves the frontend and proxies API
requests to Node. The Google loopback CLI runs on Node. In CI, `check.yml`
builds the Docker image and checks that the container serves a healthy API and
the built SPA at both `/` and `/tasks`.

The shared scheduler reads pending attempts from each feed source. Node
dispatches due polls every second with a shared concurrency limit. The
scheduler delays an unexpected poll failure by one minute for that calendar
and a failed schedule query by one minute for that source. The Cloudflare
adapters live in `apps/server/src/cloudflare`. The Worker serves static assets
and forwards API requests to one Durable Object per household. Each alarm runs
a batch of due polls to completion and reschedules from the current earliest
attempt. If the poll step fails unexpectedly, the Durable Object logs the
failure and still reschedules. If calculating the next alarm fails, it logs
that failure and schedules a retry one minute later. Subscription writes
also request rescheduling. The same Durable Object coordinates both database
choices. In CI, `e2e.yml` exercises Node and local workerd against SQLite and
Postgres, using separate Postgres databases for each runtime.

The Node API assumes a trusted household network. Cloudflare hosts a base
Worker from `main` and named Worker Previews for same-repository pull requests.
Each Preview has isolated Durable Object storage. Both the base and Previews
verify signed JWTs for the single Cloudflare Access application owned by the
base stage. See [Cloudflare setup](cloudflare.md) for CI, Access, and deployment.
