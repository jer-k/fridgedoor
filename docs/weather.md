# Household weather API

Weather starts off. On a private Node installation used for personal,
noncommercial household use, set `FRIDGEDOOR_WEATHER_PROVIDER=open-meteo` and
restart the server. An adult in the household can then explicitly choose an
approximate forecast location and a display unit through the API. Weather
settings are shared by all displays. Cloudflare Workers, including public
Previews, keep the provider off. Node also keeps it off in demo mode, when
`CI` is set, or when `NODE_ENV=test`.

The weather API is unauthenticated. Anyone who can reach it can read and
change the saved settings, including the approximate location on an opted-in
server. Keep that server on a trusted household network. Leave the provider
off for public deployments, demos, and shared test environments.

The server stores the approximate coordinates in the household database.
Backups made before clearing the location can still contain them. When
refreshing weather, the server sends the coordinates to Open-Meteo, whose
logs can retain them for up to 90 days. [Open-Meteo terms of service](https://open-meteo.com/en/terms)

On a private install with the provider enabled, open **Settings → Weather**.
Enter the latitude and longitude in decimal degrees with up to one decimal
place, pick a temperature unit, and save. **Clear weather location** removes
the saved coordinates and turns weather off on every display. Today shows
the current conditions and, when available, the high and low for the current
day at the forecast location. It labels older readings and omits weather
when no usable reading is available.

## Read and update settings

`GET /api/weather/settings` returns `version`, `unit`, `location`, and
`canConfigure`. The initial version is `0`, the unit is `celsius`, and
the location is `null`. A runtime with the provider off returns
`canConfigure: false` and hides saved coordinates.

Use `PUT /api/weather/settings` with the observed version, `celsius` or
`fahrenheit`, and the chosen location. The fields `latitudeTenths` and
`longitudeTenths` are signed integers from −900 to 900 and −1800 to 1800,
respectively. The synthetic coordinates below represent 0.0°, −140.0°.
The API rejects extra fields and fractional inputs.

```sh
origin=http://localhost:3000
curl --fail-with-body "$origin/api/weather/settings"
curl --fail-with-body -X PUT "$origin/api/weather/settings" \
  -H 'Content-Type: application/json' \
  -d '{"version":0,"unit":"fahrenheit","location":{"latitudeTenths":0,"longitudeTenths":-1400}}'
```

Send `location: null` with the current version and desired unit to clear the
stored coordinates and invalidate the cache. This is a full replacement even
when the provider is off. Saving a unit with a null location in that state
also clears any hidden coordinates. To keep them while the provider is off,
avoid sending a PUT. To remove them in the app, clear the location before
turning off the provider. Once disabled, use the API to clear the location.

A committed settings change
advances the version and sends `changed` on `GET /api/changes`. An identical
write with the current or immediately preceding version is safe to retry and
returns the current settings without emitting another change.

Invalid payloads return HTTP 400 `InvalidWeatherSettings`. Sending a
location while the provider is off returns HTTP 403
`WeatherConfigurationDisabled`. A version conflict returns HTTP 409
`Conflict`. Database failures return HTTP 503 `DatabaseUnavailable`.

## Read the current forecast

`GET /api/weather` returns one of four statuses and the settings version.

| Status        | Meaning                                            |
| ------------- | -------------------------------------------------- |
| `disabled`    | The provider is off or no location is set.         |
| `unavailable` | The enabled location has no usable recent reading. |
| `fresh`       | A reading fetched less than 15 minutes ago.        |
| `stale`       | A fallback reading fetched less than one hour ago. |

A fresh or stale reading includes `unit`, `temperature`, `weatherCode`
(a WMO weather interpretation code), `forecastDate` (the local date at the
forecast location), `timeZone` (an IANA identifier), and `fetchedAt` (UTC).
`daily` is either `{high, low}` for `forecastDate` or `null`. The read
response omits coordinates. Settings and weather responses use
`Cache-Control: no-store`.

The server requests one forecast day with automatic time zone from the fixed
Open-Meteo HTTPS endpoint. Requests have a four-second timeout and a 16 KiB
response limit, and redirects are rejected. Concurrent reads share the cache.
Each server process starts at most one provider attempt per minute, even
across settings changes. A newly configured location may briefly report
`unavailable` during that interval. Data held for an earlier revision is
discarded, including a pending fetch that completes after a settings change.

Generated Effect clients can use `HttpApiClient.make(FridgedoorApi)` and call
`client.weather.getSettings()`, `client.weather.updateSettings({ payload })`,
and `client.weather.get()`. Schemas and attribution links are exported from
`@fridgedoor/domain/weather`. Refetch settings and weather after a shared
change signal, and use the version to discard weather from earlier settings.

While displaying enabled weather, read again once a minute and on wake.
Retry a failed request after five seconds while the widget is open. Keep the
minute interval when the server returns an unavailable forecast. The server
reuses fresh readings. A forecast refresh does not publish a change event.
Stop polling on `disabled` until a settings change or reconnection.

## Attribution for displays

Fresh and stale responses include `attribution` with the provider's `name`,
`url`, `licenseUrl`, and a `convertedToFahrenheit` flag.

Place a linked **Weather data by Open-Meteo** credit adjacent to the displayed
weather. Link the CC BY 4.0 licence and indicate changes such as conversion
to Fahrenheit. [Open-Meteo](https://open-meteo.com/) · [Open-Meteo licence page](https://open-meteo.com/en/licence) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
