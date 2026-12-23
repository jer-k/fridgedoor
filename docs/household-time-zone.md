# Household time zone

`GET /api/household/time-zone` returns the configured IANA time zone and its
independent version. New and upgraded databases start at
`{"timeZone":null,"version":0}`. When the setting is null, use the chosen device's
time zone for the board. Devices with different zones can then show different
local dates.

For rolling upgrades, leave the setting null until all web clients support
the household time zone. Older clients send their device zone and can receive
a conflict when it differs from a newly configured zone.

`PUT /api/household/time-zone` accepts the same shape. Send the last-read
version and the desired IANA name, such as `"America/Los_Angeles"` or `"UTC"`.
Send an explicit `null` to restore device-local behavior. Invalid names,
numeric offsets, missing fields and invalid versions return HTTP 400. Both
endpoints return `Cache-Control: no-store`.

A change advances the version and publishes a household change after commit.
Saving the current value at the current version returns the current setting.
An exact retry of the immediately preceding change also returns the current
setting and version. Both are silent on the change stream. Other stale
versions return HTTP 409 `Conflict` with ID `household-time-zone`. Refetch and
review the setting before trying another change.

Use the setting to compute household-local dates and to supply `timeZone`
for board reads and actions. Explicit time zones on reads still control
their projections. New task completes, skips and undos, and departure
preparation links and check-offs, must match the configured zone when one is
set. The check runs in the write transaction. A mismatch returns HTTP 409
`HouseholdTimeZoneMismatch` with the current `timeZone`. Refetch the setting
and the affected board or checklist before making a new change. Exact
retries with a matching stored operation or link revision still use the
original arguments, including the original zone.

Changing the setting affects future projections and the local completion date
recorded on future writes. It preserves saved event zones, instants, dates and
completion history. The server supplies no default zone.

Agents can use `household_time_zone_get` and `household_time_zone_update`
with the same version and retry rules. Protected installs require an administrator for writes. [Household MCP](mcp.md)

## In the app

Open **Settings → Household time zone**. On protected installations, open
[Household administration](admin.md) first and sign in. Choose an IANA time zone and
select **Save time zone**. To restore per-device dates, choose **Use device
time zone** and save. The panel shows the current household setting, or
the zone this device uses when the setting is unset.

Today, Calendar, Tasks and Meals follow the household zone as soon as the
display receives it. Calendar and meal dates selected from the date
navigator stay pinned. New calendars and ICS subscriptions start with the
effective zone, and open drafts keep their original dates and zones.
Household star review shows completion times in the effective zone. The
night schedule and dimmed clock continue to follow the device clock.

If another device saves while you are editing, review the current setting
and select **Keep my choice** before saving over the newer version. If
the save response is lost, the panel checks the latest setting and can
retry the same request. A failed first read pauses date-dependent pages
until retry succeeds. The app also retries failed reads after five seconds.
After a successful read, a refresh failure leaves the last known zone
visible with a retry control.

A time-zone rejection leaves a notice while the app checks the saved
revision and reloads the relevant chores or checklist. Even if a peer has
already switched the zone back, review the refreshed day and check off
the chore again. The app never repeats a rejected action automatically.
