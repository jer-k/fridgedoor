import { DashboardGrid as Grid } from "@fridgedoor/components/dashboard-grid";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "@fridgedoor/components/dashboard-grid/base.css";

/** Empty widget views can leave comment nodes. A first element child signals that content is present. */
export function DashboardGrid<M, R>(
  h: Html.H<M>,
  widgets: ReadonlyArray<{
    readonly id: string;
    readonly span: number;
    readonly content: View.Content<M, R>;
  }>,
) {
  return Grid(h, {
    props: {
      widgets: widgets.map(({ id, span }) => ({ id, span })),
      minColumnWidth: 360,
      maxColumns: 2,
      gap: 16,
    },
    view: (grid) =>
      grid
        .root(h.div.class("items-start"))
        .children(
          grid.widgets.map((widget, index) =>
            widget
              .item(h.div.key(widget.id).class("not-has-first:hidden"))
              .children(widgets[index]?.content),
          ),
        ),
  });
}
