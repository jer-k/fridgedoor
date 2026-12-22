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

The shared scheduler reads a bounded prefix from each feed source and admits
the oldest effective attempts first, breaking ties by calendar ID. An attempt
is eligible at the later of its stored time and any in-memory retry deadline.
Node dispatches every second with a window of two scheduled polls. Cloudflare
uses a window of one. Both limits bound memory use and outbound connections
from scheduled polls. An unexpected poll failure delays that calendar by one
minute. A failed schedule query contributes a one-minute delay for that source
when calculating an alarm. The Cloudflare adapters live in
`apps/server/src/cloudflare`. The Worker serves static assets and forwards API
requests to one Durable Object per household. Each alarm waits for its poll to
finish and reschedules from the current earliest attempt, with a one-second
floor for overdue work. A slow feed delays the next alarm. If the poll step
fails unexpectedly, the Durable Object logs the failure and still
reschedules. If calculating the next alarm fails, it logs
that failure and schedules a retry one minute later. Subscription writes
also request rescheduling. The same Durable Object coordinates both database
choices. In CI, `e2e.yml` exercises Node and local workerd against SQLite and
Postgres, using separate Postgres databases for each runtime.

[Household administration](admin.md) can restrict member and time zone changes.
Other household operations stay open. Node is intended for a trusted
household network. Cloudflare hosts a public base Worker from `main` and
public named Worker Previews for same-repository pull requests. Each Preview
has isolated Durable Object storage seeded with demo data.
See [Cloudflare setup](cloudflare.md) for CI and deployment.
