import type { Member } from "@fridgedoor/domain/calendar";
import type { PreparationChoice, PreparationItem } from "@fridgedoor/domain/departure-preparation";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./preparation-items.css";

const partLabels = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

const statuses = { pending: "To do", done: "Done", skipped: "Skipped" };

export function preparationSlotDetails(
  { target }: typeof PreparationChoice.Type,
  members: ReadonlyArray<typeof Member.Type>,
) {
  const member = members.find(({ id }) => id === target.memberId)?.name ?? "Unknown assignee";

  return target.partOfDay === null ? member : [member, partLabels[target.partOfDay]].join(" · ");
}

export function PreparationItems<M>(
  h: Html.H<M>,
  items: ReadonlyArray<typeof PreparationItem.Type>,
  members: ReadonlyArray<typeof Member.Type>,
  action?: (item: typeof PreparationItem.Type) => View.Content<M>,
) {
  return h.ul
    .class("preparation-items")
    .children(
      items.map((item) =>
        h.li
          .key(item.linkId)
          .children(
            h.div.children(
              h.bdi(item.title),
              h.small(preparationSlotDetails(item, members), " · ", statuses[item.status]),
            ),
            action?.(item),
          ),
      ),
    );
}
