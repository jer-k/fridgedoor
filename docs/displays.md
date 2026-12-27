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

On a wall page, tap the pin beside the logo to **Hold this page**. The pin
appears when idle return can take you to Today, the slideshow is enabled or
the dim clock has a schedule enabled. A hold pauses all three until you tap
the pin again, change pages, reload or turn off the last applicable setting.
Changing weeks or filters keeps the hold. Releasing the pin starts a full
idle interval once other activity such as an open dialog has finished.

In **Settings → Dim clock**, enable the schedule, choose its start and end, and
save it for this display. Eligible wall pages show a dim clock after two minutes
without interaction during the schedule. Tap the clock or press a key to resume
the same page. The dim clock takes priority over idle return during its schedule.
Settings stays available after waking, and the clock waits for dialogs, edits,
drags and pending writes to finish. An allowed reminder can wake the dim
clock or photo screensaver for the usual idle interval. See [Reminders](reminders.md).

In **Settings → Appearance**, choose System, Light or Dark, then choose
Orchard, Cider, Plum or Slate. The palette cards preview the selected color
scheme. **Save appearance** applies both choices to this browser profile and
other open tabs of the same installation. System follows each device’s
current setting. A fresh display uses System and Orchard. If the server is
unavailable, the app uses the most recently confirmed appearance for that
display when available.

If someone updates the same display while you edit, Settings shows the saved
choices beside your draft. Choose **Use saved appearance** to discard the
draft, or **Keep my choices** to review and save it against the new revision.

## Customize Today

Open **Customize Today** in the Today header. Use the drag handles or the
up and down buttons to reorder widgets. **Show** controls visibility.
**Standard** uses one column and **Wide** spans two where there is room.
On a narrow display, every widget takes the full row. The first custom save
switches Today to a grid for this browser profile in both standard and wall
mode.

**Restore defaults**, below the widget list, stages the original arrangement.
Choose **Save layout**
to apply it, or **Discard and close** to leave the saved layout as it was.
If another tab or a direct client saves while you are editing, choose **Use
saved layout** to start over or **Keep my edits** to review and save your draft
against the latest revision.
If a stored layout can’t be read, choose **Restore defaults**, then
**Save layout** before making a new customization.

Today keeps the last successful layout in memory for five minutes after you
leave the page. If the layout cannot load and no copy is available, Today
shows the default widgets, including any you normally hide. Choose **Retry
layout** to reload your saved choices.

Widgets that depend on household data appear when that data is available.
In a custom layout, **Up next** can appear in either mode. Hiding it keeps the
event in the agenda when the agenda is shown. Hiding **Kitchen timers** removes
the regular timer controls from the layout, while finished timer alerts still
appear in the header and on the dim clock.
Hiding **Announcements** removes its card and posting shortcut from Today.
If someone changes the layout while either dialog is open, you can keep
working in that dialog until you close it.

## Manage displays from a phone

Use [display pairing](display-pairing.md) to name a wall display and edit its
Home preferences without signing in on the wall.

## Direct API access

Copy the **Display ID** shown in Settings to manage that browser from a
direct client. A client managing its own installation can generate a
lowercase UUIDv4 and retain it locally. Browser IDs are scoped to the
browser profile and site origin. The ID identifies a row in the household
database. It carries no authentication. Only approved links appear in the administrator’s display list.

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

## Night schedule API

`GET /api/displays/:id/night-schedule` returns that display's daily dim clock
schedule. It uses the same display ID and has its own version. An unset schedule
returns `enabled: false`, `start: "22:00"`, `end: "07:00"`, and `version: 0`.

Send the full schedule and its expected version to `PUT` on the same URL.

```sh
curl --fail-with-body "$origin/api/displays/$id/night-schedule"
curl --fail-with-body -X PUT "$origin/api/displays/$id/night-schedule" \
  -H 'Content-Type: application/json' \
  -d '{"version":0,"enabled":true,"start":"22:00","end":"07:00"}'
```

The response includes `id`, `version`, `enabled`, `start`, and `end`. The two
times must be distinct, zero-padded 24-hour `HH:mm` values. The start minute is
included and the end minute is excluded. An end before the start crosses
midnight. Times follow the display's current local time zone. During daylight
saving changes, each repeated minute follows the schedule both times, and
skipped minutes do not occur. The API stores the hours without a time zone.
A separate client needs the display’s current zone to evaluate the schedule.
Check whether the local minute is inside the window on each tick and on wake.
That way a skipped start minute still activates the schedule after the jump.

The first save creates version `1`. A change to an existing schedule increments
its version. An identical write with the current or immediately preceding version
returns the current schedule. A stale or conflicting change returns `409`
`Conflict`. Invalid IDs and payloads return `400`. Database failures return
`503` `DatabaseUnavailable`. Committed changes notify `GET /api/changes`.
Retries and unchanged schedules send no notification.

The generated Effect client exposes `client.displays.getNightSchedule({ params:
{ id } })` and `client.displays.updateNightSchedule({ params: { id }, payload })`.
The schedule schemas are exported from `@fridgedoor/domain/displays`.

## Today layout API

`GET /api/displays/:id/today-layout` returns `{ id, version, customized, widgets }`.
The version is independent of both display preferences and the night schedule.
A new display starts at version `0` with `customized: false`. The `widgets`
array always includes the current catalog in reading order, including hidden
widgets. Use it to populate an editor.

| Widget ID          | Today section                      | Default size |
| ------------------ | ---------------------------------- | ------------ |
| `weather`          | Weather                            | `standard`   |
| `kitchen-timers`   | Kitchen timers                     | `standard`   |
| `up-next`          | Next or current calendar event     | `wide`       |
| `departure`        | Upcoming departure and checklist   | `standard`   |
| `tonight`          | Tonight’s dinner                   | `standard`   |
| `countdown`        | Next countdown                     | `standard`   |
| `agenda`           | Today’s agenda                     | `standard`   |
| `chores`           | Chore progress                     | `standard`   |
| `announcements`    | Shared household announcements     | `standard`   |
| `rewards-progress` | Selected member’s rewards progress | `standard`   |

Each widget has `id`, `visible`, and `size`. For a custom layout, `standard`
occupies one column and `wide` spans the full row where there is room for two
columns. On narrow screens, both sizes occupy the full row. The heading,
date, clock and member filter belong to the page header. Rewards progress
starts hidden and can be enabled per display. The other widgets start visible,
subject to existing conditions such as weather being
configured or an upcoming departure being available. When `customized` is
false, render the existing responsive arrangement, including its header
widgets and supporting columns. When `customized` is true, render visible,
available widgets in the saved order. Hidden widgets retain their positions
and sizes for when they are shown again. The default layout shows Up next
only on a wall. Custom layouts can show it at either density. If it is hidden,
keep that event in the agenda. Keep calendar and member recovery controls
available even when the agenda is hidden. If a running client cannot decode
a newer catalog, fall back to the last known layout or the default and reload
before editing.

Send `{ version, widgets }` to `PUT` on the same URL. Use the observed
version and the full widget array to save a custom layout. Array order is
the widget order. Include every current ID exactly once, including those
with `visible: false`. A complete layout from before `rewards-progress`
was added can omit it. The server preserves its visibility, size and slot,
or appends it with the hidden default if the layout has never included it.
Unknown or duplicate IDs, other missing widgets, unsupported sizes and
invalid IDs or bodies return `400`. Saved layouts that predate a
new widget gain it at the end with its catalog visibility and size upon read.
Their existing order and revision are preserved. An older server omits
unrecognized stored widgets from its response and keeps them in their
original slots on edits. An explicit reset clears them too. If this server
cannot read a stored layout, including an unsupported value
on a known widget, it returns defaults with the stored revision. Reset at
that revision before saving a new layout.

The `rewards-progress` API and MCP settings can ship before the Today renderer.
Browsers with the API-only release omit the row from **Customize Today** and
preserve it on ordinary saves, including reorders. To show rewards progress,
use a web release with the renderer and opt in for that display.

Raw nine-widget `PUT` requests remain valid. Successful `GET` and `PUT`
responses both include the added tenth entry. Older typed clients that
validate the original nine-widget response must reload or upgrade before
using either operation.

Send `widgets: null` to restore the current default arrangement.

```sh
curl --fail-with-body "$origin/api/displays/$id/today-layout"
curl --fail-with-body -X PUT "$origin/api/displays/$id/today-layout" \
  -H 'Content-Type: application/json' \
  -d '{"version":1,"widgets":null}'
```

A first customization creates version `1`. Changes, including resetting a
custom layout, increment the version. An unchanged save or a retry with the
immediately preceding version returns the current state if it matches the
request. Resetting a display that is already on defaults is unchanged. Other
version mismatches return `409` `Conflict`. Refetch and review the layout
before retrying with its version. Database failures return `503`
`DatabaseUnavailable`. Fetch the display’s layout again on `ready` or
`changed` from `GET /api/changes`. Only committed layout changes publish a
signal.

The generated client exposes `client.displays.getTodayLayout({ params: { id } })`
and `client.displays.updateTodayLayout({ params: { id }, payload })`. The
schemas and `defaultTodayWidgets` are exported from `@fridgedoor/domain/displays`.
MCP clients can use `displays_get_today_layout` and `displays_set_today_layout`.

## Appearance API

`GET /api/displays/:id/appearance` reads a display's color scheme and Orchard
palette. Appearance has its own revision and can be saved before the display
has launch settings. A valid ID with no saved appearance returns
`colorScheme: "system"`, `palette: "orchard"` and `version: 0`.

Send both fields and the expected appearance revision to `PUT` on the same URL.

```sh
curl --fail-with-body "$origin/api/displays/$id/appearance"
curl --fail-with-body -X PUT "$origin/api/displays/$id/appearance" \
  -H 'Content-Type: application/json' \
  -d '{"version":0,"colorScheme":"dark","palette":"plum"}'
```

Both endpoints return `id`, `version`, `colorScheme` and `palette`. The first
save creates revision `1`. A change increments the revision. An identical
write with the current or immediately preceding revision returns the current
appearance. Other version mismatches return `409` `Conflict`. Read and review
the latest appearance before retrying a conflicting change. Invalid IDs and
payloads return `400`. Database failures return `503` `DatabaseUnavailable`.
Commits that create or change appearance signal `GET /api/changes`. Retried,
unchanged and rejected writes send no signal.

The Effect client exposes `client.displays.getAppearance({ params: { id } })`
and `client.displays.updateAppearance({ params: { id }, payload })`. The
`DisplayAppearance`, `DisplayAppearanceWrite`, `DisplayColorScheme` and
`DisplayPalette` schemas are exported from `@fridgedoor/domain/displays`.
MCP clients use `displays_get_appearance` and `displays_set_appearance`.

### UI integration

The API stores the preference. Clients resolve `system` against the display's
own device setting and follow changes to that setting. Apply `light` or `dark`
through the Orchard container's `data-theme` attribute. For `system`, leave
the attribute unset so the existing `color-scheme: light dark` rule applies.
Map the palette IDs to Orchard color tokens in both schemes.

| Palette ID | Label   | Color direction                     |
| ---------- | ------- | ----------------------------------- |
| `orchard`  | Orchard | Existing cream and evergreen colors |
| `cider`    | Cider   | Warm amber accents                  |
| `plum`     | Plum    | Violet accents                      |
| `slate`    | Slate   | Cool blue accents                   |

Keep Orchard typography, sizing and semantic warning colors. Choose accent
and on-accent colors as a pair, and check text, interactive edges and focus
rings against their surfaces in both schemes. Use the system and Orchard
defaults until the first read succeeds or a previously confirmed appearance
is available. Refetch the same display ID on `ready` and `changed`. Saving
appearance uses only its own revision. The dim clock still follows its
separate schedule.

## Demo photo screensaver API

`GET /api/displays/:id/screensaver` returns the settings for the built-in
demo photo slideshow as `{ id, version, enabled, idleSeconds, slideSeconds }`.
The settings have their own revision and can be saved before the display has
launch settings. A display with no saved screensaver returns `version: 0`,
`enabled: false`, `idleSeconds: 300` and `slideSeconds: 30`.

Send all three settings and the expected screensaver revision to `PUT` on
the same URL. Both timing fields are required even when disabled. Use
whole seconds, from 120 through 3600 for `idleSeconds` and from 10 through
120 for `slideSeconds`, inclusive.

```sh
curl --fail-with-body "$origin/api/displays/$id/screensaver"
curl --fail-with-body -X PUT "$origin/api/displays/$id/screensaver" \
  -H 'Content-Type: application/json' \
  -d '{"version":0,"enabled":true,"idleSeconds":300,"slideSeconds":30}'
```

Both endpoints return the effective settings. The first save creates revision
`1`, and subsequent changes increment it. A matching payload with the current
or immediately preceding revision returns the current settings. Other revision
mismatches return `409` `Conflict`. Refetch and review the settings before
retrying with their revision. Invalid IDs, values, missing fields and extra
fields return `400`. Database failures return `503` `DatabaseUnavailable`.
Only commits that create or change screensaver settings signal
`GET /api/changes`.

The generated Effect client exposes `client.displays.getScreensaver({ params: { id } })`
and `client.displays.updateScreensaver({ params: { id }, payload })`.
`DisplayScreensaver`, `DisplayScreensaverWrite` and `defaultDisplayScreensaver`
are exported from `@fridgedoor/domain/displays`. MCP uses
`displays_get_screensaver` and `displays_set_screensaver`.

### UI integration

Scope the query and draft to the browser's Display ID and refetch on `ready`
and `changed` from the household change stream. Use the off default until
the settings are confirmed. Submit only the three settings and their own
revision, and offer to review saved choices on conflict. A renderer should
use the configured seconds for inactivity and slide rotation on eligible
wall pages, honor the dim clock schedule and the existing idle blockers, and
resume the same page when the user wakes the display. Choose the demo photos
from assets bundled with the client. The API and MCP accept only slideshow
settings. The browser-local controls below manage private photos separately.

Open **Settings → Photo screensaver** to enable the slideshow and set its
two timings. Settings apply to this browser's Display ID. Edits take effect
after saving. If a peer changes the settings while a draft is open, review
the saved values and choose which set to keep before saving again.

The slideshow runs on wall pages outside Settings. A scheduled dim clock
takes priority during its local window. On other pages, an enabled idle
return takes the display to Today first. Open dialogs, pending work and
unacknowledged kitchen timers defer the slideshow. A hidden tab stops
rotation and starts a fresh idle interval when visible again. Tap or press
a key to wake on the same page. Slides change without animation.

The bundled images are synthetic illustrations. The Orchard illustration
is shared with Today. The lake and desert images were drawn procedurally
for the slideshow.

## Private photo capability API

`GET /api/displays/:id/screensaver/capability` returns
`{ id, version, enabled, privatePhotosAllowed }` with `Cache-Control: no-store`.
The revision and enabled flag come from the same screensaver read. A valid
Display ID without saved settings returns revision `0` and `enabled: false`.
Invalid IDs return `400`, and database failures return `503` `DatabaseUnavailable`.

The server defaults to `privatePhotosAllowed: false`. An operator can set
`FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED=true` at startup on a private Node install.
Workers, public Previews, demo mode, test runs and CI always return `false`.
Keep an opted-in Node server on a trusted household network.
Remove the opt-in and restart Node to revoke permission. This leaves the
screensaver revision unchanged. Recheck permission on reload, wake and
reconnect, and after household changes. If a read fails or the answer is stale,
use only the bundled images.

The capability reports operator permission even when the screensaver setting
is disabled. The capability is read-only. The player needs separate browser
approval and a fresh matching Display ID and screensaver revision with both
booleans true.

The generated client exposes `client.displays.getScreensaverCapability({ params: { id } })`.
`DisplayScreensaverCapability` is exported from `@fridgedoor/domain/displays`.
MCP exposes the same read as `displays_get_screensaver_capability`.

### Use private photos on this browser

On an opted-in private Node install, save the slideshow as enabled, then
open **Settings → Private photos on this browser** on the wall itself.
This is a **one-time local copy**. Fridgedoor does not connect to Google Photos
or iCloud Photos, retain access to a folder, or follow album changes. To
update a collection, export and import it again. Removing an image at the
source does not erase a saved copy. Pairing a display or opening the same
URL on another browser does not transfer these photos.

1. Export an album you have permission to display. Unzip downloads and
   put just the JPEGs for the wall in one folder, without subfolders,
   videos or sidecar files.
   For HEIC photos on iCloud.com, [choose Most Compatible](https://support.apple.com/en-us/111762).
2. Select **Choose album folder** where supported. If a browser warns about
   sharing files with the site, choose only that prepared folder. Alternatively,
   **Choose private photos** opens the device’s file picker. The OS decides
   which providers are available. Selecting files there imports just those files.
3. Review the thumbnails and count. **Cancel import** discards the prepared
   selection. Failed imports and cancelled choices preserve the previous photos
   and approval. Leaving Settings or hiding the page discards a pending review.
4. Choose **Save photos here** or **Replace saved photos**. This replaces
   the whole collection and clears playback approval. Select **Approve playback
   on this browser** to use the new copies.

Approval applies to this browser profile, site origin
and the current Display ID and saved screensaver revision. If a peer changes
either timing or turns the slideshow off and on again, approve the new settings
locally before private playback resumes.

The browser checks permission before showing private photos, when the page
becomes visible, after reconnecting and after household updates. While the
slideshow is active it checks at least every 10 seconds in a responsive,
visible tab. A failed, expired, denied or mismatched check falls back to
bundled images while the slideshow remains eligible. Observed operator
revocation or a saved settings revision change clears the old approval.

The browser stores up to 200 resized JPEGs in IndexedDB, with a 64 MiB
limit for the prepared collection. It rejects a selection that exceeds the
limits or includes an unsupported file. It does not import a partial album.
Playback reads one slide at a time for new imports. Existing inline selections
of up to six photos keep their approvals. Reload older tabs before managing
photos after an upgrade.

An input JPEG can be up to 12 MiB,
8,192 pixels per side and 24 megapixels. The browser decodes it and saves a
new JPEG up to 1,600 pixels per side and 512 KiB, without its original metadata
or filename. The app displays the copies on a canvas and sends no private
photo data or approval to the server. Copies are accessible to this site's
browser profile. They can be evicted by the browser, and clearing the site's
browser data removes them.

**Remove private photos from this browser** clears the collection and its
approval even when permission is revoked or the app is offline. Open Settings
while the app is loaded to reach this control offline. This does not remove
the original files from the device.
