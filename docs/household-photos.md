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
puts it last in membership order. Shuffle is an album setting.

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
