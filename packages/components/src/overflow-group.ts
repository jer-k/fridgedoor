import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { fitOverflowItems } from "./overflow-fit.ts";

const Gap = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));

/** A named horizontal group of ordered item IDs, with optional spacing in CSS pixels. */
export const OverflowGroupProps = Schema.Struct({
  label: Schema.NonEmptyString,
  items: Schema.Array(Schema.NonEmptyString),
  gap: Schema.optional(Gap),
});

/** Props accepted by the headless OverflowGroup. */
export type OverflowGroupProps = typeof OverflowGroupProps.Type;

const Message = UiSchema.TaggedEnum({ MeasuredFit: { visible: Schema.Natural } });

const px = (value: string) => Number.parseFloat(value) || 0;

/** Observes the row and its intrinsic widths, batching measurements before the next paint. */
const MeasureOverflow = Mount.makeStream(
  "MeasureOverflow",
  { args: { gap: Gap } },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<typeof Message.Type>((queue) =>
      Effect.gen(function* () {
        const view = node.ownerDocument.defaultView;

        if (view === null) return;

        let gap = initial.gap;
        let frame: number | undefined;
        let reported: number | null = null;
        let items: HTMLElement[] = [];
        let counter: HTMLElement | null = null;

        const measure = () => {
          frame = undefined;

          if (node.getClientRects().length === 0) return;

          const style = view.getComputedStyle(node);

          const insets =
            px(style.paddingLeft) +
            px(style.paddingRight) +
            px(style.borderLeftWidth) +
            px(style.borderRightWidth);

          const available = Math.max(0, node.getBoundingClientRect().width - insets);
          const widths = items.map((item) => item.getBoundingClientRect().width);

          const visible = fitOverflowItems(
            widths,
            available,
            gap,
            counter?.getBoundingClientRect().width ?? 0,
          );

          if (visible === reported) return;

          const active = node.ownerDocument.activeElement;

          if (items.some((item, index) => index >= visible && item.contains(active))) {
            node.focus({ preventScroll: true });
          }

          reported = visible;
          Queue.offerUnsafe(queue, Message.MeasuredFit({ visible }));
        };

        const schedule = () => {
          frame ??= view.requestAnimationFrame(measure);
        };

        const sizes = new view.ResizeObserver(schedule);

        const watchChildren = () => {
          const nextItems = Array.from(
            node.querySelectorAll<HTMLElement>(':scope > [data-part="item"]'),
          );

          const nextCounter = node.querySelector<HTMLElement>(':scope > [data-part="overflow"]');
          const previous = new Set(counter === null ? items : [...items, counter]);
          const next = new Set(nextCounter === null ? nextItems : [...nextItems, nextCounter]);

          for (const child of previous) {
            if (!next.has(child)) sizes.unobserve(child);
          }

          for (const child of next) {
            if (!previous.has(child)) sizes.observe(child, { box: "border-box" });
          }

          items = nextItems;
          counter = nextCounter;
          schedule();
        };

        const children = new view.MutationObserver(watchChildren);

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            sizes.observe(node);
            children.observe(node, { childList: true });
            watchChildren();
          }),
          () =>
            Effect.sync(() => {
              sizes.disconnect();
              children.disconnect();

              if (frame !== undefined) view.cancelAnimationFrame(frame);
            }),
        );
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            gap = next.gap;
            schedule();
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

const intrinsic = { flex: "none", inlineSize: "max-content" };

const concealed = {
  position: "absolute",
  insetInlineStart: "0",
  insetBlockStart: "0",
  visibility: "hidden",
};

const counterCell = { gridArea: "1 / 1" };

/** Headless measured row with a consumer-rendered item prefix and overflow count. */
export const OverflowGroupNoDeps = Html.component({
  name: "OverflowGroup",
  props: OverflowGroupProps,
  model: Schema.Struct({ visible: Schema.NullOr(Schema.Natural) }),
  message: Message,
  restore: false,
}).make({
  init: () => ({ visible: null }),
  update: {
    MeasuredFit: ($, { visible }) => $.evolve({ visible }),
  },
  parts: (p, model) => {
    const { props } = p;
    const gap = props.gap ?? 0;
    const visible = Math.min(model.visible ?? 0, props.items.length);
    const overflowCount = model.visible === null ? 0 : props.items.length - visible;

    return {
      root: p.part(["div", "section"], (b) =>
        b
          .attrs({
            "data-part": "root",
            "data-overflow-group": "",
            role: "group",
            "aria-label": props.label,
            tabindex: "-1",
          })
          .style({
            display: "flex",
            alignItems: "center",
            columnGap: `${gap}px`,
            minInlineSize: "0",
            position: "relative",
            overflow: "clip",
          })
          .onMount(MeasureOverflow({ gap })),
      ),
      items: props.items.map((id, index) => {
        const hidden = index >= visible;

        return {
          id,
          visible: !hidden,
          item: p.part(["div", "span"], (b) =>
            b
              .attrs({
                "data-part": "item",
                "data-overflowed": hidden ? "" : undefined,
                "aria-hidden": hidden ? "true" : undefined,
                inert: hidden ? "" : undefined,
              })
              .style(hidden ? { ...intrinsic, ...concealed } : intrinsic),
          ),
        };
      }),
      overflowCount,
      overflow: p.part(["div", "span"], (b) =>
        b.attrs({ "data-part": "overflow", "aria-hidden": "true", inert: "" }).style({
          ...intrinsic,
          ...(overflowCount === 0 ? concealed : undefined),
          display: "grid",
          whiteSpace: "nowrap",
        }),
      ),
      overflowSizer: p.part("span", (b) =>
        b.attr("data-part", "overflow-sizer").style({ ...counterCell, visibility: "hidden" }),
      ),
      overflowLabel: p.part("span", (b) =>
        b.attr("data-part", "overflow-label").style({
          ...counterCell,
          contain: "inline-size",
          overflow: "hidden",
          textAlign: "center",
        }),
      ),
      status: p.part(["div", "span"], (b) =>
        b
          .attrs({
            "data-part": "status",
            role: "status",
            "aria-live": "polite",
            "aria-atomic": "true",
          })
          .style({
            position: "absolute",
            inlineSize: "1px",
            blockSize: "1px",
            clipPath: "inset(50%)",
            overflow: "hidden",
            whiteSpace: "nowrap",
          }),
      ),
    };
  },
});

/** OverflowGroup with no application Layers required. */
export const OverflowGroup = OverflowGroupNoDeps;
