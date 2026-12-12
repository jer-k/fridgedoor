import type { ListItem } from "@fridgedoor/domain/lists";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";

export const itemControl = (id: string) => Html.ref(`list-item:${id}`, "button");

export function listItems<M, Item extends ListItem>(
  h: Html.H<M>,
  listId: string,
  name: string,
  items: readonly Item[],
  blocked: (id: string) => boolean,
  checked: (item: Item) => M,
  controls?: (item: Item) => View.Input<M, never>,
) {
  return h.ul
    .class("lists-items")
    .attr("aria-label", name)
    .children(
      items.map((item) =>
        h.li
          .key(`${listId}:${item.id}`)
          .class(controls ? "lists-item-with-aisle" : "")
          .attr("data-checked", item.checked ? "" : undefined)
          .children(
            h.button
              .ref(itemControl(item.id))
              .class("lists-item")
              .attrs({
                type: "button",
                role: "checkbox",
                "aria-checked": item.checked ? "true" : "false",
                "aria-disabled": blocked(item.id) ? "true" : undefined,
              })
              .on("click", checked(item))
              .children(
                h.span.class("lists-check").attr("aria-hidden", "true"),
                h.span.class("lists-item-text").children(item.text),
              ),
            controls?.(item),
          ),
      ),
    );
}
