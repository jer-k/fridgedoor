import { DashboardGrid as Grid } from "@fridgedoor/components/dashboard-grid";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "@fridgedoor/components/dashboard-grid/base.css";

/**
 * Only two slim widgets fit on a line because three thirds leave no room for
 * the gaps. Growing shares the space equally, including when only one remains.
 * Empty views can leave comments, so only count widgets with element children.
 */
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
        .root(h.div.class("flex flex-wrap items-start"))
        .children(
          grid.widgets.map((widget, index) =>
            widget
              .item(
                h.div
                  .key(widget.id)
                  .class(
                    "not-has-first:hidden",
                    grid.columns === 2 && widget.span === 1 ? "grow basis-1/3" : "basis-full",
                  ),
              )
              .children(widgets[index]?.content),
          ),
        ),
  });
}
