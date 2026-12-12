import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { fitOverflowItems } from "./overflow-fit.ts";

const Gap = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));

const ItemIds = Schema.Array(Schema.NonEmptyString);

const sameItems = Schema.toEquivalence(ItemIds);

/** A named horizontal group of ordered item IDs, with optional spacing in CSS pixels. */
export const OverflowGroupProps = Schema.Struct({
  label: Schema.NonEmptyString,
  items: ItemIds,
  gap: Schema.optional(Gap),
});

/** Props accepted by the headless OverflowGroup. */
export type OverflowGroupProps = typeof OverflowGroupProps.Type;

const Message = UiSchema.TaggedEnum({ MeasuredFit: { visible: ItemIds } });

const px = (value: string) => Number.parseFloat(value) || 0;

function inlineInsets(style: CSSStyleDeclaration) {
  return (
    px(style.paddingLeft) +
    px(style.paddingRight) +
    px(style.borderLeftWidth) +
    px(style.borderRightWidth)
  );
}

/** Observes layout widths and requests one measurement for a batch of changes. */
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
        let reported: readonly string[] | null = null;
        let items = new Map<HTMLElement, string>();
        let counter: HTMLElement | null = null;

        const outerWidth = (element: HTMLElement) => {
          const style = view.getComputedStyle(element);

          return px(style.width) + (style.boxSizing === "border-box" ? 0 : inlineInsets(style));
        };

        const measure = () => {
          frame = undefined;

          if (node.getClientRects().length === 0) return;

          const style = view.getComputedStyle(node);

          const available = Math.max(
            0,
            px(style.width) - (style.boxSizing === "border-box" ? inlineInsets(style) : 0),
          );

          const count = fitOverflowItems(
            Array.from(items.keys(), outerWidth),
            available,
            gap,
            counter === null ? 0 : outerWidth(counter),
          );

          const visible = [...items.values()].slice(0, count);

          if (reported !== null && sameItems(reported, visible)) return;

          const root = node.getRootNode();

          const active =
            root instanceof view.ShadowRoot ? root.activeElement : node.ownerDocument.activeElement;

          const visibleIds = new Set(visible);

          for (const [item, id] of items) {
            if (!visibleIds.has(id) && item.contains(active)) {
              node.focus({ preventScroll: true });
              break;
            }
          }

          reported = visible;
          Queue.offerUnsafe(queue, Message.MeasuredFit({ visible }));
        };

        const schedule = () => {
          frame ??= view.requestAnimationFrame(measure);
        };

        const sizes = new view.ResizeObserver(schedule);

        const watchChildren = () => {
          const nextItems = new Map<HTMLElement, string>();

          for (const item of node.querySelectorAll<HTMLElement>(":scope > [data-overflow-id]")) {
            const id = item.getAttribute("data-overflow-id");

            if (id !== null) nextItems.set(item, id);
          }

          const nextCounter = node.querySelector<HTMLElement>(':scope > [data-part="overflow"]');

          for (const item of items.keys()) {
            if (!nextItems.has(item)) sizes.unobserve(item);
          }

          for (const item of nextItems.keys()) {
            if (!items.has(item)) sizes.observe(item, { box: "border-box" });
          }

          if (nextCounter !== counter) {
            if (counter !== null) sizes.unobserve(counter);

            if (nextCounter !== null) sizes.observe(nextCounter, { box: "border-box" });
          }

          items = nextItems;
          counter = nextCounter;
          schedule();
        };

        /** WebKit can skip resize notifications for content under visibility: hidden. */
        const changedHiddenContent = ({ target }: MutationRecord) => {
          const element = target instanceof view.Element ? target : target.parentElement;

          return element?.closest('[data-overflowed], [data-part="overflow-sizer"]');
        };

        const children = new view.MutationObserver((records) => {
          if (records.some((record) => record.target === node && record.type === "childList")) {
            watchChildren();
          } else if (records.some(changedHiddenContent)) {
            schedule();
          }
        });

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            sizes.observe(node);
            children.observe(node, {
              childList: true,
              subtree: true,
              attributes: true,
              characterData: true,
            });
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

const intrinsic = { inlineSize: "max-content" };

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
  model: Schema.Struct({ visible: Schema.NullOr(ItemIds) }),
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
    const visible = new Set(model.visible);
    const measured = model.visible !== null;
    const overflowCount = measured ? props.items.filter((id) => !visible.has(id)).length : 0;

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
            "--overflow-group-gap": `${gap}px`,
            position: "relative",
          })
          .onMount(MeasureOverflow({ gap })),
      ),
      items: props.items.map((id) => {
        const hidden = !visible.has(id);

        return {
          id,
          visible: !hidden,
          item: p.part(["div", "span"], (b) =>
            b
              .attrs({
                "data-part": "item",
                "data-overflow-id": id,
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
        }),
      ),
      status: p.part(["div", "span"], (b) =>
        b
          .attrs({
            "data-part": "status",
            role: measured ? "status" : undefined,
            "aria-live": measured ? "polite" : undefined,
            "aria-atomic": measured ? "true" : undefined,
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
