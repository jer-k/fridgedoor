# Google Calendar setup

fridgedoor reads Google calendars with your own Google Cloud OAuth client.
There is no shared fridgedoor client and no relay, and the server does not
need a public domain. Publishing is off by default. A [protected
administrator](admin.md) can enable publishing separately for each secondary
calendar.

You need:

- A Google account that can create a Google Cloud project.
- A fridgedoor server you can reach from a desktop or laptop with a browser.
  The server can be a headless box that is only on your home network.

## 1. Create a Cloud project and enable the Calendar API

1. Open the [Google Cloud console](https://console.cloud.google.com/) and
   create a project, for example `fridgedoor-home`.
2. Go to **APIs & Services → Library**, search for **Google Calendar API**
   and select **Enable**.

## 2. Configure the consent screen

Open **Google Auth Platform** (also listed as **OAuth consent screen**).

1. **Branding:** enter an app name such as `fridgedoor` and your email as the
   support and developer contact.
2. **Audience:** choose **External** for personal Gmail accounts. Choose
   **Internal** only if every household account belongs to your own Google
   Workspace organization. Internal apps need no verification and their
   tokens do not expire after 7 days.
3. **Data access:** add these two scopes:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly`
4. **Test users:** while the app is in Testing, add every Google account
   that will connect.

### Testing or In production

An External app starts in **Testing**. In Testing, Google issues refresh
tokens that **expire after 7 days**. fridgedoor then reports "Google rejected
the refresh token because it was revoked or expired" and you have to
reconnect the account every week.

To avoid this, select **Publish app** on the Audience page to set the
publishing status to **In production**. You don't need to submit the app for
verification for household use. Google shows a "Google hasn't verified this
app" warning during sign-in. Select **Advanced**, then **Go to fridgedoor**,
to continue. An unverified app is limited to 100 users, which is plenty for a
household.

## 3. Create the OAuth client

Go to **Clients → Create client**.

| Client type         | Use it when                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Desktop app**     | Default. You connect accounts with the loopback helper. The server can be reachable only on your LAN.        |
| **Web application** | Advanced. The server has an HTTPS address, for example through Tailscale, and you sign in from its web flow. |

Copy the client ID and client secret.

A refresh token only works with the client that issued it, so configure the
server with the same client you connect accounts with. If you switch client
types later, reconnect each account.

## 4. Configure the server

Set these variables for the server, for example in `apps/server/.env`, and
restart it:

```sh
GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
# Optional: how often to poll each Google calendar, in seconds (default 300).
CALENDAR_GOOGLE_POLL_INTERVAL_SECONDS=300
```

Google features are disabled while either variable is unset.
`GET /api/google` reports `{ "enabled": true, "webFlow": false }` once the
client is configured.

## 5. Connect an account with the loopback helper

Run the helper from a clone of this repository on a computer with a browser.
The browser must run on the **same computer** as the helper, because Google
redirects to `http://127.0.0.1`. That computer also needs to reach the
fridgedoor server.

```sh
export GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
export GOOGLE_CLIENT_SECRET=GOCSPX-...
pnpm google:connect --server http://fridgedoor.local:3000
```

The helper:

1. Listens once on `127.0.0.1` on a random port.
2. Prints a Google consent URL that uses PKCE and asks for offline access.
3. Waits up to five minutes for a redirect with the matching `state`.
4. Exchanges the code for a refresh token.
5. Sends the refresh token to `POST /api/google/accounts` and prints the
   connected email address.

The helper never prints the refresh token. Prefer environment variables to
`--client-id` and `--client-secret` flags, which can end up in shell history.
Run `pnpm google:connect --help` for every option, including `--port` for a
fixed port and `--login-hint` to preselect an account.

Run the helper again with the same Google account to replace its refresh
token. The account keeps its ID and linked calendars.

## 6. Choose calendars

List the connected accounts and an account's calendars:

```sh
curl http://fridgedoor.local:3000/api/google/accounts
curl http://fridgedoor.local:3000/api/google/accounts/ACCOUNT_ID/calendars
```

Create a fridgedoor calendar for one of them. The server runs the first sync
before it saves the calendar, and answers 422 if Google refuses the request.

```sh
curl -X POST http://fridgedoor.local:3000/api/calendars \
  -H 'content-type: application/json' \
  -d '{
    "value": { "id": "family", "name": "Family", "colour": "#3b82f6", "timeZone": "America/Los_Angeles" },
    "source": "google",
    "ownerId": null,
    "google": { "accountId": "ACCOUNT_ID", "calendarId": "family123@group.calendar.google.com" }
  }'
```

The server then polls the calendar every 5 minutes with jitter, using
Google's incremental sync tokens. Failures back off exponentially up to a day
and respect Google's `Retry-After`. `POST /api/calendars/family/refresh`
syncs immediately. Generic event edits and ICS uploads always answer 403 on Google calendars.

`DELETE /api/google/accounts/ACCOUNT_ID` removes the account and its refresh
token and stops syncing its calendars. The calendars and their last synced
events stay until you delete them. You can still rename such a calendar, or
update it with a new `google` link to a connected account, which replaces its
events with a full sync.

## Allow changes on a secondary calendar

Leave links read-only unless the whole household and all connected assistants
should be allowed to publish changes. Keep the API and MCP private. Begin with
a dedicated test account and an unshared secondary calendar with synthetic
events. A read-only OAuth grant cannot publish. Review the requested
`calendar.events` and `calendar.calendarlist.readonly` scopes with the account
owner before connecting. Google's consent covers more than the selected link.

1. Configure [protected administration](admin.md) behind HTTPS. Leave
   `FRIDGEDOOR_GOOGLE_WRITE_PIN` unset. Connect and link each calendar as above.
2. On a personal device, open **Settings → Calendars**. Match the remote ID
   to the intended calendar in Google. Select **Allow Google writes** and
   **Confirm as admin**. Sign in if prompted. Check for **Google writes on**.
   The server requires writer or owner access and Google's secondary-calendar
   marker (`dataOwner`). It refuses shared primary calendars and calendars
   with missing evidence, even when Google allows edits.
3. In Calendar, choose **Add to Google**. If several calendars are writable,
   choose one from the menu. Calendars with the same name show their Google
   IDs. Review the destination shown in the editor. Use **Repeat** to create a series. Open
   an existing event and choose **Edit event** to change just that occurrence
   or the entire series when available. Series with exceptions cannot be
   replaced or deleted here. Review them in Google Calendar.
4. To revoke access, select **Turn off Google writes** and confirm. Incoming
   sync continues. Reconnecting the account or replacing a link requires
   fresh approval. A role or scope change can still prevent publication.
   Check Google before retrying an unconfirmed change.

In Day or Week, drag an appointment or its end handle, review the Google
calendar name and new times, then choose **Save change**. The event details
also offer **Move or resize**. Cancel leaves the event unchanged. Undo
restores a one-off event if it has not changed since the save. A grid change
to a repeating appointment affects only the selected occurrence. Use the
event editor to change the entire series.

The [HTTP contract](calendar-api.md#publish-a-google-test-appointment) covers
concurrency and retry rules. For a separate supervised one-off trial, use
the [private round-trip runbook](google-roundtrip.md) only with explicit
approval. The [synthetic tests](calendar-provider-testing.md) need no account.

## Advanced: the web redirect flow over Tailscale HTTPS

Google only redirects to HTTPS addresses or to `localhost`, so the web flow
needs an HTTPS origin for the server. With
[Tailscale HTTPS](https://tailscale.com/kb/1153/enabling-https):

1. Enable MagicDNS and HTTPS certificates for your tailnet.
2. On the server, run `tailscale serve --bg 3000`. The server is then
   available at `https://<machine>.<tailnet>.ts.net`.
3. Create a **Web application** client with the authorized redirect URI
   `https://<machine>.<tailnet>.ts.net/api/google/oauth/callback`.
4. Configure the server with that client and the redirect URI:

   ```sh
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_REDIRECT_URI=https://<machine>.<tailnet>.ts.net/api/google/oauth/callback
   ```

5. Start a sign-in and open the returned `authorizationUrl` in a browser on
   a device in your tailnet:

   ```sh
   curl -X POST https://<machine>.<tailnet>.ts.net/api/google/oauth/start \
     -H 'content-type: application/json' -d '{}'
   ```

Google redirects back to the callback, which checks the `state`, redeems the
code with its PKCE verifier and connects the account. Pending sign-ins are
kept in server memory for 10 minutes and can be used once.

## Security notes

- **Calendar connections remain open on the household network.** Anyone who can reach the
  server can read calendars, connect or remove Google accounts, and create
  Google-backed calendars. Keep the server on a trusted network such as your
  home LAN or tailnet.
- **Refresh tokens are stored unencrypted in the database.** Database files
  and backups contain them, so protect them like passwords. Encrypting them at
  rest is a planned follow-up.
- The API accepts refresh tokens but never returns them. Errors, logs and
  sync status never include tokens, client secrets or authorization codes.
- To revoke access, remove the app at
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions)
  and delete the account in fridgedoor.

## Manual check

The automated tests use a fake Google server. Before relying on a real
account, check one sync by hand:

1. Configure a Desktop client and the server as above.
2. Connect an account with `pnpm google:connect` and confirm that
   `GET /api/google/accounts` shows its email address.
3. Create a fridgedoor calendar for a Google calendar that has a single
   event, an all-day event and a recurring event with one moved and one
   deleted occurrence. Compare `GET /api/occurrences` for that month with
   Google Calendar.
4. Edit, add and delete events in Google Calendar, call
   `POST /api/calendars/<id>/refresh` and confirm the changes appear.
5. Leave the server running for an hour and confirm `sync.lastSyncAt`
   advances about every 5 minutes with no `lastError`.
6. Record the result in the pull request.
