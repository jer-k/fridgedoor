# Server architecture

The Effect HttpApi, migrations, stores and feed polling logic live in
`apps/server/src`. The API layer takes the migrated database, feed HTTP client
and destination policy, and scheduler from its runtime. Shared stores use
`SqlClient`. App and calendar migrations have separate histories.

| Runtime                      | Default store            | Alternative store           |
| ---------------------------- | ------------------------ | --------------------------- |
| Node 26                      | SQLite via `node:sqlite` | Postgres via `DATABASE_URL` |
| Cloudflare Workers (planned) | Durable Object SQLite    | Postgres via Hyperdrive     |

Node adapters live in `apps/server/src/node`. Node serves the API and the built
SPA on one port. During development Vite serves the frontend and proxies API
requests to Node. The Google loopback CLI runs on Node. In CI, `check.yml`
builds the Docker image and checks that the container serves a healthy API and
the built SPA at both `/` and `/tasks`.

The shared scheduler registers a due queue and earliest pending time for each
feed source. Node dispatches due polls every second with a shared concurrency
limit. The planned Cloudflare runtime will use one Durable Object per household
to handle API requests and drive polling with alarms. Each alarm will run the
due polls and schedule the next pending attempt. Changes to subscriptions also
request rescheduling. If a feed source's next-attempt query fails, the
scheduler logs a warning and reports a retry one minute later for that source.

The API assumes a trusted household network. Public Cloudflare deployments will
sit behind Cloudflare Access, with signed Access tokens verified by the Worker.
