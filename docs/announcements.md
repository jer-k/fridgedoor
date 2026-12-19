# Shared announcements API

The `announcements` group in `FridgedoorApi` manages plain-text notes shared
by the household. The schemas are available at `@fridgedoor/domain/announcements`.
Use `HttpApiClient.make(FridgedoorApi)` for typed access.

| HTTP request                                 | JSON body or query               | Success                              |
| -------------------------------------------- | -------------------------------- | ------------------------------------ |
| `GET /api/announcements`                     |                                  | `200` with an array of announcements |
| `POST /api/announcements`                    | Body with `id` and `text`        | `201` with the current announcement  |
| `PUT /api/announcements/:announcementId`     | Body with `text` and `version`   | `200` with the current announcement  |
| `PUT /api/announcements/:announcementId/pin` | Body with `pinned` and `version` | `200` with the current announcement  |
| `DELETE /api/announcements/:announcementId`  | Query parameter `version`        | `204`                                |

Each announcement has `id`, `text`, `pinned` and `version`. New
announcements start unpinned. The list includes all active announcements,
pinned first, then by ASCII ID within each group. Pin and unpin use the same
endpoint with the desired boolean. A text edit preserves the pin state.

Generate a fresh ID such as a UUIDv4 for each new announcement. IDs have
1–128 ASCII characters, start with a letter or digit, and can include
letters, digits, underscores and hyphens. Text must contain a non-whitespace
character, have at most 1,000 UTF-16 code units, and contain well-formed
Unicode with no NUL. The API preserves whitespace, including line breaks.
Render the stored value as plain text.

## Versions, retries and changes

- Retry creation with the same ID and original text. The server returns the
  active record, including any edits or pin changes. Another original text
  or any reuse of a deleted ID returns `409 Conflict`.
- Pass the latest observed version to edit, pin, unpin or delete. A change
  to the text or pin state advances the shared version. Setting a field to
  its existing value with the current version preserves the version.
- Retry a write with the original arguments and version. The latest applied
  edit or pin change can be replayed while its result is current. A stale
  version from a different operation or an older revision returns `409`.
  Refetch the list and review the current state before submitting a new write.
- An exact delete retry returns `204`, including after restart. The server
  clears the text and pin state and retains the ID and final revision.
  A different delete version returns `409`. Create a new note with a fresh
  ID after deletion.
- An edit or pin change for a missing or deleted ID returns `404 NotFound`.
  Deletion of an ID that never existed also returns `404`. Both `404` and
  `409` include the resource `id` and the error `_tag`. Invalid requests
  return `400`. Database errors return `503 DatabaseUnavailable`.

Watch `GET /api/changes` and refetch after `ready` or `changed`. Creation,
text changes, pin changes and deletion publish after commit. Retries, unchanged
requests and rejected writes leave the stream unchanged.

The [MCP tools](mcp.md#tools-by-area) use the same contract. The
`announcements_list` tool returns an `announcements` array in its result
object. Successful deletion returns `{ "ok": true }`.

## On Today

Use **Post** to share a note. Today previews up to two pinned
notes, or one note when there are no pins. **View all** opens the full list
with Edit, Pin or Unpin, and Remove controls. Remove asks for confirmation.

Open drafts stay in place while other devices post or edit. When the note
you are editing changes, **Use current text** replaces the editor text with
the displayed version. If you made changes, **Keep my draft** keeps your text
and lets you save it against the version you reviewed. If the note was
deleted while you were editing, you can keep your draft as a new post.
When loading fails, Today marks the last loaded notes as possibly out of date.
Open the list and choose **Retry loading** to refresh them.
While offline, you can type a draft and send it after reconnecting. When
a change cannot be confirmed, **Retry change** resends the same request.
If another client hides Announcements for this display, an open dialog
stays usable until you close it. Show the widget in **Customize Today** to
bring the card and its shortcuts back.
