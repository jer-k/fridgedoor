# Run fridgedoor in Docker

From the repository root, run:

```sh
docker compose up --build app
```

Open `http://localhost:3000`. The container runs Node 26, serves the built web
app, and stores SQLite at `/data/fridgedoor.db` on the `app` volume. The health
endpoint is `/api/health`. Keep the volume to preserve household data.

The `app` service is opt-in. The default Compose services still start Postgres
for development. To use Postgres for the app, set `DATABASE_URL` on the app
container to a Postgres connection URL. Ensure its hostname is reachable from
the container. Other server settings, including Google OAuth, can be passed
through as container environment variables.

Keep the published port on a trusted network or behind an authenticated proxy.
