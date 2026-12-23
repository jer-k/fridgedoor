# Name and manage a display

On a private Node installation, a linked device can opt into [Web Push](web-push.md).
Unlinking stops future sends and removes that link’s notification subscription.

Pairing lets you change a browser's [Home preferences](displays.md) from a
personal device. It requires [household administration](admin.md). Use your
private HTTPS installation on both devices. In an open demo anyone can approve
or remove links, so use sample data only.

## Pair from a phone

1. On the wall, open **Settings → Display pairing → Get pairing code**.
   Keep Settings open. The two groups of four characters are valid for five
   minutes. The wall needs no administrator sign-in.
2. On your phone, open **Household administration → Manage displays**.
   Enter a name and the code from the wall. Spaces, a hyphen and lowercase
   letters are fine. Check the physical display before pressing **Approve display**.
3. Look for **Linked as** on the wall. The phone lists the name, a display ID
   suffix, approximate last contact and the current settings. Use **Refresh
   displays** after another person makes a change or if a save was interrupted.
   Read the result before trying again.

Reloading Settings hides the code. If approval hasn't happened, choose
**Get new pairing code**. A new code replaces the previous one. A pending
request belongs to one browser. Another tab clears a replaced code after it
checks the current pairing status. Successful status checks also resynchronize
the displayed lifetime with the server. Settings accounts for the time spent
waiting for start and status responses. If the browser loses its stored proof, wait for the old code to
expire. Attempts share a household limit.

## Edit or remove a link

**Edit** changes the name, start page, layout and idle return. The start page
and layout take effect the next time the display opens Home (`/`). An explicit
URL still wins. Remote edits leave the current task open. The idle setting can
apply on an already open wall page, subject to the normal idle and edit checks.
An older edit cannot overwrite newer preferences or a replacement link. If the
display changed, refresh, compare the draft with the saved values and reopen it.

Confirm **Unlink** on the phone or **Unlink this display** on the wall.
The display keeps its preferences, local photos and playback approval. Clearing
site data instead erases local storage, including photos and pairing proof.
The old name stays listed until you remove it. Pair the new browser explicitly.

Last seen means the browser contacted the installation. A running app normally
checks in every 90 seconds. Sleeping browsers and offline devices can lag.
Presence updates are quiet and never wake the wall.

## Access and HTTP contract

A display UUID identifies shared settings. Existing LAN and MCP clients can
still read and change those settings by UUID. Pairing associates a name and
configuration only. It grants no household login or remote access to photos.
A client that knows an unlinked UUID can reserve a pending code and delay
pairing. Keep the installation on a trusted network.

All seven operations require protected or demo administration. Send
`X-Fridgedoor-Admin: 1` on every mutation. Browser requests must have the
same origin. Keep codes, browser proof and credentials out of URLs and logs.
Responses use `Cache-Control: no-store`. No pairing endpoints are available
through MCP.

### Display browser

The browser stores a random 32-byte token in IndexedDB. Each POST sends its
display `id` and `token` (64 lowercase hexadecimal characters) in JSON.
The server stores only digests of codes and tokens. No Basic login is needed.

- `POST /api/display-pairing/start` returns `code`, `expiresAt` and
  `remainingMs`. Use `rotate: false` with a fresh token to create a challenge.
  With `rotate: true`, only a matching pending code can be replaced. An active
  link must be removed first.
- `POST /api/display-pairing/status` returns `state` of `unlinked`, `pending`
  (with expiry and remaining duration), or `linked` (with `linkId` and `name`).
  A missing or incorrect proof gives no link details. A successful contact
  updates last seen at most once per minute without publishing a change.
- `POST /api/display-pairing/unlink` also requires the current `linkId`.

### Administrator

In protected mode these requests require administrator credentials. A 401
doesn't prompt here. Sign in through `/admin` or use **Refresh access**.

- `GET /api/admin/displays` lists approved entries only. Each has `linkId`,
  `revision`, `name`, `lastSeen` and `preferences` including display ID and
  preference version. Absolute timestamps use server Unix milliseconds.
- `POST /api/admin/displays/approve` accepts `name` (1–64 trimmed characters)
  and `code`. It consumes the code once and returns the new entry.
- `PUT /api/admin/displays` accepts `linkId`, `revision`, `name` and
  `preferences` with `version`, `launch`, `density` and `wallIdleReturn`.
  The link and preference checks are atomic. Success returns the revised entry.
- `POST /api/admin/displays/unlink` requires `linkId` and `revision`.

A 409 means the code, proof, link or revision no longer matches. Refresh
before deciding what to do next. A 429 means the installation has reached
16 starts or 10 approval attempts in a one-minute window, or 32 pending
displays. Invalid guesses count. Wait before trying again. New starts remove
expired entries. Approval checks expiry against the server clock after any
wait for the pending row, even before cleanup.

A named display edit publishes a household change when it writes a
preferences row. A name-only edit that already has those saved preferences
is quiet. Starting, approving, listing, reporting presence and either kind
of unlink are quiet. Rejected requests publish no household change.
