# Run fridgedoor in Docker

From the repository root, run:

```sh
docker compose up --build app
```

Open `http://localhost:3000`. The container runs Node 26, serves the built web
app, and stores SQLite at `/data/fridgedoor.db` on the `app` volume. The health
endpoint is `/api/health`. Keep the volume to preserve household data.

On shutdown, the server gives active HTTP requests up to five seconds to finish.
Open screens reconnect automatically when the server returns. If you shorten
Compose's `stop_grace_period`, keep it above five seconds to allow time for cleanup.

The `app` service is opt-in. The default Compose services still start Postgres
for development. To use Postgres for the app, set `DATABASE_URL` on the app
container to a Postgres connection URL. Ensure its hostname is reachable from
the container. Other server settings, including Google OAuth, can be passed
through as container environment variables.

Keep the published port on a trusted network or behind an authenticated proxy.

Compose passes through `FRIDGEDOOR_ADMIN_EMAIL` and `FRIDGEDOOR_ADMIN_PASSWORD`
from the operator environment. Supply both through a secret manager or
leave both unset. Use HTTPS and restrict direct access to the backend port.
For a same-host HTTPS proxy, replace the Compose port mapping
`3000:3000` with `127.0.0.1:3000:3000`. For a containerized proxy, remove
the published port and connect to `app:3000` on the proxy's internal network.
Preserve the original Host and forward Origin, Authorization and
X-Fridgedoor-Admin.
See [household administration](admin.md) for the exact access boundary.

## Demo household

To initialize a fresh app volume with sample members, tasks and calendars, run:

```sh
FRIDGEDOOR_DEMO_DATA=true docker compose up --build app
```

For local development without Docker, use `FRIDGEDOOR_DEMO_DATA=true pnpm dev`.
Node defaults to an empty household. The first startup records the
initialization decision, so use a fresh database or volume for a demo.
`FRIDGEDOOR_DEMO_TIME_ZONE` sets the local start date and time zone for sample
tasks and calendar events. It defaults to `America/Los_Angeles`. Cloudflare’s
`prod` stage rejects demo data.
