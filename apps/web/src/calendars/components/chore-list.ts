import { Checkbox } from "#components/ui/checkbox";
import { List, ListRow } from "#components/ui/list-row";
import { Schema } from "effect";
import type { Html } from "effect/ui/html";

/** Keep the write target and versions in the owning panel. The column returns only the observed identity. */
export const ChoreItem = Schema.Struct({
  key: Schema.String,
  title: Schema.String,
  detail: Schema.String,
  identity: Schema.String,
  checked: Schema.Boolean,
  disabled: Schema.Boolean,
  ownerId: Schema.NullOr(Schema.String),
  carried: Schema.Boolean,
  minute: Schema.optional(Schema.Natural),
});

export function ChoreList<M>(
  h: Html.H<M>,
  rows: ReadonlyArray<typeof ChoreItem.Type>,
  carried: boolean,
  onChore: (event: { identity: string }) => M,
  onJump?: (minute: number) => M,
) {
  return List(h, {
    label: carried ? "Carried forward" : "Scheduled chores",
    children: rows.flatMap((row) =>
      row.carried !== carried
        ? []
        : [
            ListRow(h, {
              key: row.key,
              title: row.title,
              onPress:
                onJump !== undefined && row.minute !== undefined ? onJump(row.minute) : undefined,
              detail: row.detail,
              leading: h.span.attr("data-completion-action", row.identity).children(
                Checkbox(h, {
                  key: row.key,
                  checked: row.checked,
                  disabled: row.disabled,
                  label: row.title + " · " + row.detail,
                  onToggle: () => onChore({ identity: row.identity }),
                }),
              ),
            }),
          ],
    ),
  });
}
