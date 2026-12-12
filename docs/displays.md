# Display preferences

Open **Settings → Display** on the browser you want to configure. **Open from
home** chooses Today, Calendar or Tasks. **Home layout** chooses Standard or
Wall. These preferences apply when that browser opens `/`. An explicit page
URL keeps its own view, layout and filters. On the home URL, an explicit
`view` or `density` query parameter still takes precedence.

The optional idle return goes from wall-mode Calendar, Tasks, Lists or Meals to wall-mode
Today after two minutes of inactivity. It waits until dialogs and edits finish.
The first successful connection imports an existing idle choice if the
installation has no settings on the server. When the server is unavailable,
the browser can still open home using its last confirmed preferences or the
defaults. A fresh browser defaults to Tasks, Standard and idle return off.

## Direct API access

Copy the **Display ID** shown in Settings to manage that browser from a
direct client. A client managing its own installation can generate a
lowercase UUIDv4 and retain it locally. Browser IDs are scoped to the
browser profile and site origin. The ID identifies a row in the household
database. It carries no authentication, and the API has no display list.

Read the current settings before writing. A valid ID with no saved record
returns the defaults with version `0`.

```sh
origin=http://localhost:3000
id=60fceb7f-feba-47b6-9c3e-d90040d62bb4
curl --fail-with-body "$origin/api/displays/$id"
```

Send all three preferences and the version observed by the client. This
example creates the initial preference at version `1`.

```sh
curl --fail-with-body -X PUT "$origin/api/displays/$id" \
  -H 'Content-Type: application/json' \
  -d '{"version":0,"launch":"today","density":"wall","wallIdleReturn":true}'
```

Both responses are shaped like
`{"id":"60fceb7f-feba-47b6-9c3e-d90040d62bb4","version":1,"launch":"today","density":"wall","wallIdleReturn":true}`.
Updates increment the revision when preferences change. A matching payload
with the current version or the immediately preceding version returns the
current record without creating a new revision. Other version mismatches
return HTTP 409 `Conflict`. Read the latest preferences and review them before
retrying with their version. Invalid IDs and bodies return HTTP 400. Database
failures return HTTP 503 `DatabaseUnavailable`.

Effect clients can use `HttpApiClient.make(FridgedoorApi)` and call
`client.displays.get({ params: { id } })` or
`client.displays.update({ params: { id }, payload })`. The schemas and
`DisplaysGroup` are exported from `@fridgedoor/domain/displays`. A committed
write sends the shared `changed` signal on `GET /api/changes`. Clients can
refetch their own ID on `ready` or `changed`.
