# Phase 3 · Shared pages and widget instances

[Brief](../household-customization.md) · [Previous](02-features.md) · [Next](04-editor.md)

**Deliverable.** An administrator creates School Morning from a preset,
chooses people, saves it and sends the URL to the kitchen wall. A second
browser can open it and check off a chore. The full editor follows in phase 4.
Keep Today on its current implementation through phase 5.

## Proposed document

Use a dashboard domain so the data model stays distinct from web route
files. Keep a page’s content and placements together under one revision.
A minimal two-instance example follows. Production IDs should be opaque,
URL-safe and independent of names.

```json
{
  "id": "morning",
  "version": 1,
  "schemaVersion": 1,
  "name": "School Morning",
  "canvas": "scroll",
  "widgets": [
    { "id": "a", "kind": "chores", "options": { "memberId": "ada", "part": "morning" } },
    { "id": "b", "kind": "chores", "options": { "memberId": "linus", "part": "morning" } }
  ],
  "layout": {
    "base": [
      { "id": "a", "x": 0, "y": 0, "w": 6, "h": 4 },
      { "id": "b", "x": 6, "y": 0, "w": 6, "h": 4 }
    ],
    "overrides": {}
  }
}
```

- Use a tagged union of known widget kinds with typed options. Store IDs
  of shared records and resolve live values through existing queries.
  Exclude copied task contents, credentials, local media, HTML, scripts and
  arbitrary URLs. A page link grants no new permissions.
- Use trimmed names of 1–80 characters and initially allow up to 32
  widgets per page. Give duplicate names a distinguishing hint when
  picking a destination. Check payload size, IDs, duplicate instances,
  coordinates, bounds, collisions and one placement per instance in each
  saved layout. Use [phase 4 geometry](04-editor.md) from the first save.
- Keep `version` for edit conflicts and `schemaVersion` for decoding.
  Empty drafts are valid. An empty saved page explains how to add content.
  Preserve an unknown future document on read failure. Do not let an older
  editor silently save a partial replacement.

## Proposed operations

| Request                                 | Result                                                                                                                |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /api/pages`                        | Ordered summaries with ID, name and version. No widget data fetches.                                                  |
| `GET /api/pages/:id`                    | Current definition or a missing-page response.                                                                        |
| `PUT /api/admin/pages/:id`              | Create at version zero with a fresh ID, or replace the whole document at its observed version. Return the saved page. |
| `DELETE /api/admin/pages/:id?version=…` | Remove the observed page and return its ID. Retain a tombstone for retries and prevent stale recreation.              |

Use a revisioned row per ID in `fridgedoor_pages`. Store validated JSON
alongside indexed identity, name, revision and deletion status. Use a
transaction for conditional writes. Replaying an identical deletion returns
the original outcome. Reject a stale edit or delete. Reserve the built-in
Today ID for phase 6. Never cascade a page deletion to tasks or lists.

Use the [access matrix](02-features.md#proposed-policy) and
[shared API rules](../household-customization.md#shared-engineering-rules).
Expose `pages_list` and `pages_get` through MCP. Record credential-based
exclusions for administrator writes. Test invalid references on creation,
later deletion of a referenced record, concurrent edits, replay after a
lost reply, and unauthorized writes including direct HTTP.

## Working page before the builder

1. Add the owning `dashboards/` slice and domain types, typed route
   `/pages/:id`, Settings list at `/settings/pages` and editor entry at
   `/settings/pages/:id`. Mirror routes in [the web tree](../web-architecture.md).
   The list provides Open and a copyable URL. Admin actions include New,
   Duplicate, Rename and Delete with confirmation. A new or duplicated
   page gets fresh page and widget IDs, with all placement references
   remapped. Save only on confirmation. A rename preserves the URL.
2. Offer School Morning with Weather, Departure, Agenda and one Chores
   instance per selected child. Let the administrator choose real household
   members or use a household-wide chore view. Avoid seeding fake names.
   If a member disappears, show a repair action. Never broaden their filter
   to everyone silently.
3. Extract only the necessary behavior from the
   [Today dashboard](../../apps/web/src/today/components/today-dashboard.ts).
   Reuse existing completion, preparation, calendar and weather operations.
   Keep household time zone, overdue behavior, revision checks and live
   refresh. Share equal query keys. Scope child state, DOM IDs, labels,
   dialogs and focus targets to stable instance IDs. A move must keep an
   open control usable. Avoid duplicate announcements or timer watchers.
4. Keep a failed widget local. Show useful empty, unavailable and retry
   states. Omit disabled features before starting their reads. Preserve
   their definitions. If nothing can show, explain why and offer a safe
   destination. On deletion during use, finish pending work and show the
   missing page. Never replace a dirty draft on a live update.

## Proof and rollout

Deliver the API, then a viewer with a real preset, then management.
Keep existing routes usable if a page definition fails. Exercise creation,
duplication, rename, stale deletion and retirement of an ID in store and
HTTP tests. In plays, swap two independently filtered chore instances and
verify focus, pending writes and errors follow the correct instance.
Extend [Today coverage](../../apps/web/test/today/components/today-dashboard.play.test.ts)
where behavior is extracted. Use two browser contexts to complete a
chore, see it on the other screen and open the same link after renaming.
Check affected `task-completions`, `departure-checklists`, `calendar`,
`household-changes` and `outage-display` models.

**Done when** the preset works through the public page URL without an
admin login, writes use existing household operations and only an
administrator can change page definitions on a protected install.
