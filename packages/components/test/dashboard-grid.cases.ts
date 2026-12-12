import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DashboardGrid, DashboardGridProps, DashboardGridWidget } from "../src/dashboard-grid.ts";
import { DragArea, Placement, reorder } from "../src/dnd/index.ts";

const ExampleProps = Schema.Struct({
  maxColumns: DashboardGridProps.fields.maxColumns,
  minColumnWidth: DashboardGridProps.fields.minColumnWidth,
  gap: DashboardGridProps.fields.gap,
  width: DashboardGridProps.fields.minColumnWidth,
});

const ExampleMessage = UiSchema.TaggedEnum({
  RequestedSpan: { id: DashboardGridWidget.fields.id, span: DashboardGridWidget.fields.span },
  Dropped: { item: Schema.String, zone: Schema.String, placement: Placement },
});

const widgets = new Map<
  string,
  {
    readonly layout: Omit<DashboardGridWidget, "id">;
    readonly label: string;
    readonly detail?: string;
  }
>([
  ["overview", { layout: { span: 2, maxSpan: 3 }, label: "Overview", detail: "3 open projects" }],
  ["notes", { layout: { span: 1, maxSpan: 2 }, label: "Notes" }],
  [
    "activity",
    { layout: { span: 3, minSpan: 2 }, label: "Activity", detail: "2 updates this week" },
  ],
  ["links", { layout: { span: 1, maxSpan: 1 }, label: "Links", detail: "4 saved resources" }],
]);

const labels = Object.fromEntries([...widgets].map(([id, { label }]) => [id, label]));

const DashboardGridExample = Html.component({
  name: "DashboardGridExample",
  props: ExampleProps,
  model: Schema.Struct({
    order: Schema.Array(Schema.String),
    spans: Schema.Record(Schema.String, DashboardGridWidget.fields.span),
  }),
  message: ExampleMessage,
}).make({
  init: () => ({ order: [...widgets.keys()], spans: {} }),
  update: {
    RequestedSpan: ($, { id, span }) => $.evolve({ spans: { ...$.model.spans, [id]: span } }),
    Dropped: ($, drop) => $.evolve({ order: (order) => reorder(order, drop) }),
  },
  view: (h, model) =>
    DragArea(h, {
      props: { labels, pressDelay: 180 },
      onEmit: { Dropped: ExampleMessage.Dropped, PutBack: () => undefined },
      view: (dragArea) =>
        dragArea
          .root(h.div)
          .style({ maxInlineSize: `${h.props.width ?? 880}px`, padding: "8px" })
          .children(
            DashboardGrid(h, {
              props: {
                maxColumns: h.props.maxColumns,
                minColumnWidth: h.props.minColumnWidth,
                gap: h.props.gap,
                widgets: model.order.flatMap((id) => {
                  const layout = widgets.get(id)?.layout;

                  return layout === undefined
                    ? []
                    : [{ ...layout, id, span: model.spans[id] ?? layout.span }];
                }),
              },
              onEmit: { RequestedSpan: ExampleMessage.RequestedSpan },
              view: (dashboardGrid) =>
                dashboardGrid.root(h.section.attr("aria-label", "Workspace dashboard")).children(
                  dashboardGrid.widgets.map(({ id, span, item, narrower, wider, spanStatus }) => {
                    const label = labels[id] ?? id;

                    const card = h.article
                      .key(id)
                      .attr("aria-label", label)
                      .style({
                        outline: dragArea.over?.zone === id ? "2px solid currentColor" : undefined,
                      });

                    return dragArea
                      .zone(
                        dragArea.item(item(card), id, { handle: true }),
                        id,
                        dashboardGrid.columns === 1 ? "vertical" : "horizontal",
                      )
                      .children(
                        h.h2(label),
                        id === "notes"
                          ? h.input
                              .attr("aria-label", "Scratch note")
                              .style({ boxSizing: "border-box", maxInlineSize: "100%" })
                          : h.p(widgets.get(id)?.detail),
                        spanStatus(h.p).children(`${span} ${span === 1 ? "column" : "columns"}`),
                        h.div.style({ display: "flex", flexWrap: "wrap", gap: "4px" }).children(
                          narrower(h.button, `Narrow ${label}`).children("−"),
                          wider(h.button, `Widen ${label}`).children("+"),
                          dragArea
                            .handle(
                              h.button.attrs({ type: "button", "aria-label": `Move ${label}` }),
                              id,
                            )
                            .style({ minInlineSize: "44px", minBlockSize: "44px" })
                            .children("Move"),
                        ),
                      );
                  }),
                ),
            }),
            dragArea.announcer(h.div),
            dragArea.instructions(h.div),
            dragArea.via === "pointer" && dragArea.dragging !== null
              ? dragArea
                  .preview(h.div)
                  .style({ padding: "8px", background: "Canvas", border: "1px solid currentColor" })
                  .children(labels[dragArea.dragging])
              : null,
          ),
    }),
});

/** Responsive and narrow dashboard fixtures with consumer-owned spans and order. */
export const DashboardGridCases = Case.make(DashboardGridExample, {
  responsive: { props: { maxColumns: 4, minColumnWidth: 180, gap: 12, width: 880 } },
  narrow: { props: { maxColumns: 4, minColumnWidth: 180, gap: 12, width: 280 } },
});
