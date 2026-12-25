# Household photo library

The library keeps private **display copies** on a self-hosted Node server.
Keep your originals. The browser-only collection stays on its own device.
There is no migration, account connection or automatic upload.

## Installation and retention

On a private HTTPS installation, set up [protected administration](admin.md),
set `FRIDGEDOOR_PHOTO_LIBRARY_ENABLED=true` and restart Node. Leave demo
data off. The library is off by default and unavailable on Workers, demo
boards and ordinary CI and test installations. The independent
`FRIDGEDOOR_PRIVATE_PHOTOS_ENABLED` setting controls only the browser
collection. Neither flag grants a wall access to a household album.
Settings and administration show library controls only when the installation
reports support through [the access check](admin.md#http-contract).
A failed access check leaves existing offline approval subject to its expiry.
A successful check in Settings with the library off clears household slides
and ends playback even if a previous album request is still outstanding.

Keep the database, volumes, logs and backups private. Do not record request
or response bodies at a proxy. The SQL database holds the display copies,
thumbnails and album names, including in backups. Limit access and use
encrypted storage. Stopping the service or disabling the flag blocks new
reads and writes but preserves saved albums. Delete unwanted photos before
disabling the library. Deleting removes the live database rows. Old backups
and database journals follow the operator's retention policy.

The library holds up to 200 photos across 32 albums. A photo can belong to
several albums. Removing a photo from an album leaves the library copy and
other memberships intact. Deleting an album stops its grants and preserves
the photos. Deleting a photo removes it from every album. Adding a photo
puts it last in membership order. When albums have the same name, use the
short identifier beside the name to check which one you are changing. Shuffle is an album setting.

## From a phone to a wall

1. Sign in at `/admin` on the phone or desktop. In **Household photos**,
   choose **Manage photos**, name an album and choose **Create album**.
2. Choose **Upload photos** and select JPEGs. The browser prepares one
   at a time, corrects orientation and sends smaller display copies without
   the original metadata. Keep the page open. The limit per original is
   12 MiB, 24 megapixels and 8192 pixels on either edge. Export HEIC and
   other formats as JPEG first. For a mixed batch, check the numbered
   errors and pick only the failed files again. If the connection breaks,
   refresh the library before retrying. A submitted photo may have arrived.
3. Use **Display pairing** in Settings on the wall and **Manage displays**
   on the phone to link it. On the wall enable the photo screensaver and
   save the idle time and slide interval. Keep Settings open.
4. On the phone refresh the library, choose the album, then choose
   **Assign to** for that wall and confirm. Share the separate photo code
   only with someone at the intended display. Repeat for each wall.
5. On that wall choose **Check for album** under **Household album** in
   Settings. Enter the photo code, choose whether to allow offline playback
   and choose **Approve album**. The wall needs no admin sign-in.
   Leave Settings and open a wall page. The album plays at screensaver
   time. An empty or unavailable album falls back to the separately
   approved local collection or the built-in slideshow.

Changing the name, shuffle setting or membership updates all walls that
approved that album. A wall checks about every five seconds while the app
is running. Save the name and shuffle setting with **Save album**.
Assigning another album ends the old server grant immediately. Check for
the new album and approve it on the wall. The same trusted pairing can
do this without another code. If screensaver settings change, check and
approve again for the new settings. Another browser needs its own pairing
and approval, even at the same URL.

## Offline playback and removal

By default the wall needs a connection. A failed check hides household
photos. **Keep offline copies for 15 minutes** lets the open app cache
up to the first 32 slides in this browser (at most 16 MiB). Availability
depends on browser storage and completed downloads. The app itself still
needs a connection to load. The offline window ends 15 minutes after the
last successful check. On wake or reconnect the wall checks again. A
sleeping or closed browser cannot erase its data until it runs again.
Expiry clears cached slides but leaves the approval for a later online check.

Use **Revoke access** on the phone, **Stop album** on the
wall or unlink the display to end access. Connected walls clear their
household copies on the next check. Offline walls can continue to show
removed or revoked photos until the window ends. Stopping on the wall
clears its approval and cached slides locally first. If the request cannot
reach the server, revoke there too before assigning again. Clearing site
data removes the browser's pairing and local collections. Stopping household
photos alone leaves the separate browser-only collection intact.

After a refusal, the browser retains a separate photo key so an administrator
can reassign an album without another code. No album plays until you approve
again. Choose **Forget photo access** to remove this key locally. If the
server still holds the previous assignment, have the administrator revoke
it before issuing a new code.

## Private HTTP contract

All operations use same-origin JSON POST with `X-Fridgedoor-Admin: 1` and
return `Cache-Control: no-store`. Keep identifiers, proofs, codes, names
and photo data out of URLs. There are no public file URLs, MCP tools or
shared change messages for the library. The public display settings never
include its state. See the [typed payloads](../packages/domain/src/photos.ts).

### Administrator

Use the protected administrator's credentials with `/api/admin/photos/`.
There is no browser challenge on these operations. Sign in at `/admin`.

- `library` takes an empty object and returns the current revision,
  photo IDs, albums with ordered members, and assignments with status.
- `change` takes that revision and one change. Use `create`, `edit`,
  `deleteAlbum`, `add`, `remove`, `deletePhoto`, `assign` or `revoke`.
  Assignment targets an active pairing's link ID. Revocation names the
  exact grant. The response contains the new revision and, when needed,
  a one-time photo code visible only in this reply.
- `upload` takes the revision, album ID and one canonical base64 JPEG.
  The JSON body may be up to 1,400,000 bytes. Other requests are limited
  to 4,096 bytes. Compressed bodies are refused. The server admits one
  decoder at a time, checks JPEG input up to 1 MiB, 24 megapixels and
  8,192 pixels on either side, applies orientation and re-encodes without
  metadata. It saves a slide up to 1,600 pixels and 512 KiB plus a
  thumbnail up to 192 pixels and 32 KiB. Both are stored as base64.
  Insertion and album membership commit together, returning the new revision.
- `thumbnail` takes a photo ID and returns just the thumbnail JPEG as base64.

Use the returned revision for each subsequent change. On 409 or a lost
reply, read the library again and check what saved. Submitting the same
revision twice cannot insert a second copy. A 422 reports bad image,
capacity or decoder busy. A failed file does not roll back previous files.
If an initial code is lost, assign again to issue a replacement.

### Paired wall

Use `/api/wall-photos/` without administrator credentials. Every request
needs a current display ID, link ID and pairing token. A separate random
32-byte photo key, encoded as lowercase hex, belongs to this browser.
Only hashes of the key and code are stored on the server.

- `offer` takes the pairing and a photo key or null. An initial offer
  reveals only a grant ID and that a code is required. A trusted browser
  can see the name of a replacement album. No offer returns null.
- `accept` takes the pairing, grant ID, independent key and the initial
  eight-character code. After first approval a reassignment on the same
  trusted link needs fresh local consent with that key and a null code.
  All offers expire in ten minutes or after eight attempts. Acceptance
  consumes the offer. Reconcile a lost response with `album`.
- `album` takes the pairing, grant ID and photo key. It returns only the
  accepted album's name, order, shuffle, revision and photo IDs. Approval
  covers future changes in that album.
- `slide` also requires the exact album revision and member photo ID.
  A stale request cannot fetch removed items. Read the manifest again if
  a slide is refused.
- `stop` takes the same proof as `album` and removes that grant if current.

Each assignment replaces the old grant immediately, even before acceptance.
Unlinking, revoking or deleting the album removes the trust record. After
trust loss, including lost browser storage, revoke any existing assignment
and assign again with a fresh code. Future reads of an invalid grant are
denied. A server cannot retract bytes already delivered or erase a disconnected
browser remotely. Use only trusted displays.
