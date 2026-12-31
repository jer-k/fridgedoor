import type { ListItem } from "@fridgedoor/domain/lists";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { CheckRow } from "#components/ui/check-row";
import { List } from "#components/ui/list-row";

export const itemControl = (id: string) => Html.ref(`list-item:${id}`, "button");

export function listItems<M, Item extends ListItem, R = never>(
  h: Html.H<M>,
  listId: string,
  name: string,
  items: readonly Item[],
  availability: { readonly checkable: boolean; readonly pendingItems: readonly string[] },
  checked: (item: Item) => M,
  controls?: (item: Item) => View.Element<M, R>,
) {
  return List(h, {
    label: name,
    children: items.map((item, index) =>
      CheckRow(h, {
        key: `${listId}:${item.id}`,
        title: item.text,
        checked: item.checked,
        onToggle: () => checked(item),
        loading: availability.pendingItems.includes(item.id),
        disabled: !availability.checkable,
        separated: item.checked && items[index - 1]?.checked === false,
        ref: itemControl(item.id),
        trailing: controls?.(item),
      }),
    ),
  });
}
