import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0));

/** A widget's stable id, requested column span and optional span bounds. */
export const DashboardGridWidget = Schema.Struct({
  id: Schema.String,
  span: PositiveInt,
  minSpan: Schema.optional(PositiveInt),
  maxSpan: Schema.optional(PositiveInt),
});

/** A decoded widget layout entry. */
export type DashboardGridWidget = typeof DashboardGridWidget.Type;

/** The controlled widget layout and the settings for responsive columns. */
export const DashboardGridProps = Schema.Struct({
  /** Widgets in reading and display order, with unique ids. */
  widgets: Schema.Array(DashboardGridWidget),
  /** Maximum column count. Defaults to 4. */
  maxColumns: Schema.optional(PositiveInt),
  /** Target minimum column width in CSS pixels. Defaults to 200. */
  minColumnWidth: Schema.optional(PositiveInt),
  /** Space between tracks in CSS pixels. Defaults to 12. */
  gap: Schema.optional(Schema.Natural),
});

/** Decoded settings for DashboardGrid. */
export type DashboardGridProps = typeof DashboardGridProps.Type;

/** A request to set a widget's controlled column span. */
export const DashboardGridEvents = UiSchema.TaggedEnum({
  RequestedSpan: { id: Schema.String, span: PositiveInt },
});

/** A decoded DashboardGrid event. */
export type DashboardGridEvents = typeof DashboardGridEvents.Type;

const DashboardGridMessage = UiSchema.TaggedEnum({
  MeasuredInlineSize: { width: Schema.Finite },
  ClickedResize: { id: Schema.String, step: Schema.Literals([-1, 1]) },
});

const ObserveDashboardWidth = Mount.makeStream("ObserveDashboardWidth", {}, (node: HTMLElement) =>
  Stream.callback<number>(
    Effect.fnUntraced(function* (queue) {
      const Observer = node.ownerDocument.defaultView?.ResizeObserver;

      if (Observer === undefined) return;

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const observer = new Observer(([entry]) => {
            if (entry === undefined) return;

            const width = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
            Queue.offerUnsafe(queue, width);
          });

          observer.observe(node);

          return observer;
        }),
        (observer) => Effect.sync(() => observer.disconnect()),
      );
    }),
    { bufferSize: 1, strategy: "sliding" },
  ).pipe(
    Stream.changes,
    Stream.map((width) => DashboardGridMessage.MeasuredInlineSize({ width })),
  ),
);

const gapOf = (props: DashboardGridProps) => props.gap ?? 12;

const columnsAt = (width: number, props: DashboardGridProps) => {
  const gap = gapOf(props);
  const fit = Math.floor((width + gap) / ((props.minColumnWidth ?? 200) + gap));

  return Math.max(1, Math.min(fit, props.maxColumns ?? 4));
};

const spanAt = (widget: DashboardGridWidget, columns: number) => {
  const max = Math.min(widget.maxSpan ?? columns, columns);
  const min = Math.min(widget.minSpan ?? 1, max);
  const span = Math.min(max, Math.max(min, widget.span));

  return { min, max, span };
};

const withGeometry = (style: string | undefined, geometry: string) =>
  style ? `${style};${geometry}` : geometry;

/** Responsive grid parts for ordered, consumer-rendered widgets and controlled column spans. */
export const DashboardGridNoDeps = Html.component({
  name: "DashboardGrid",
  props: DashboardGridProps,
  model: Schema.Finite,
  message: DashboardGridMessage,
  events: DashboardGridEvents,
  restore: false,
}).make({
  init: () => 0,
  update: {
    MeasuredInlineSize: (_, { width }) => width,
    ClickedResize: ($, { id, step }) => {
      const widget = $.props.widgets.find((widget) => widget.id === id);

      if (widget === undefined) return $.model;

      const { span, min, max } = spanAt(widget, columnsAt($.model, $.props));
      const next = span + step;

      return next < min || next > max
        ? $.model
        : $.emit(DashboardGridEvents.RequestedSpan({ id, span: next }));
    },
  },
  parts: (p, width) => {
    const columns = columnsAt(width, p.props);
    const gap = gapOf(p.props);

    return {
      columns,
      root: p.part(["div", "section", "ul", "ol"], (b) =>
        b
          .attrs({
            "data-dashboard-grid": "",
            "data-columns": String(columns),
          })
          .forward((node) =>
            node.attr(
              "style",
              withGeometry(
                node.elementAttrs.style,
                `--dashboard-grid-columns:${columns};--dashboard-grid-gap:${gap}px`,
              ),
            ),
          )
          .onMount(ObserveDashboardWidth()),
      ),
      widgets: p.props.widgets.map((widget) => {
        const { id } = widget;
        const { span, min, max } = spanAt(widget, columns);
        const statusId = p.id("span", id);

        const control = (direction: "narrower" | "wider", step: -1 | 1, disabled: boolean) =>
          p.part("button", (b, label: string) =>
            b
              .attrs({
                type: "button",
                "data-dashboard-resize": direction,
                "aria-label": label,
                "aria-describedby": statusId,
                "aria-disabled": disabled ? "true" : undefined,
              })
              .on("click", DashboardGridMessage.ClickedResize({ id, step })),
          );

        return {
          id,
          span,
          item: p.part((b) =>
            b
              .attrs({ "data-dashboard-widget": "", "data-span": String(span) })
              .forward((node) =>
                node.attr(
                  "style",
                  withGeometry(node.elementAttrs.style, `--dashboard-grid-span:${span}`),
                ),
              ),
          ),
          narrower: control("narrower", -1, span === min),
          wider: control("wider", 1, span === max),
          spanStatus: p.part(["div", "p", "span"], (b) =>
            b.attrs({ id: statusId, role: "status", "aria-atomic": "true" }),
          ),
        };
      }),
    };
  },
});

/** DashboardGrid with no application Layers required. */
export const DashboardGrid = DashboardGridNoDeps;
