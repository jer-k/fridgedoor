import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

/** Accessible scroll region name, controlled refresh state and optional touch configuration. */
export const PullToRefreshProps = Schema.Struct({
  label: Schema.String,
  refreshing: Schema.Boolean,
  disabled: Schema.optional(Schema.Boolean),
  threshold: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
});

/** The consumer-owned inputs to PullToRefresh. Threshold is finger travel in CSS pixels. */
export type PullToRefreshProps = typeof PullToRefreshProps.Type;

const Reason = Schema.Literals(["pull", "button"]);

/** Requests a refresh from a committed touch pull or native button activation. */
export const PullToRefreshEvents = UiSchema.TaggedEnum({
  RequestedRefresh: { reason: Reason },
});

const viewportAttribute = "data-pull-to-refresh-viewport";

const offsetProperty = "--pull-to-refresh-offset";

const slop = 8;

const ignoredTargets =
  "button, a[href], input, select, textarea, label, summary, [contenteditable]:not([contenteditable='false']), [role='button'], [role='link'], [data-pull-to-refresh-ignore]";

interface Pull {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  distance: number | null;
}

/** Leave nested scrollers, selections and interactive descendants in charge of their input. */
const canStart = (node: HTMLElement, view: Window, event: TouchEvent) => {
  if (!/^(auto|scroll|overlay)$/.test(view.getComputedStyle(node).overflowY)) return false;

  for (const target of event.composedPath()) {
    if (target === node) break;

    if (!(target instanceof Element)) continue;

    if (target.hasAttribute(viewportAttribute) || target.matches(ignoredTargets)) return false;

    const { overflowX, overflowY } = view.getComputedStyle(target);

    if (
      (target.scrollWidth > target.clientWidth && /^(auto|scroll|overlay)$/.test(overflowX)) ||
      (target.scrollHeight > target.clientHeight && /^(auto|scroll|overlay)$/.test(overflowY))
    ) {
      return false;
    }
  }

  const selection = node.ownerDocument.getSelection();

  return (
    selection === null ||
    selection.isCollapsed ||
    !(node.contains(selection.anchorNode) || node.contains(selection.focusNode))
  );
};

const TrackPull = Mount.makeStream(
  "TrackPullToRefresh",
  { args: { blocked: Schema.Boolean, threshold: Schema.Finite } },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<typeof PullToRefreshEvents.Type>((queue) =>
      Effect.gen(function* () {
        const document = node.ownerDocument;
        const view = document.defaultView;

        if (view === null) return;

        let args = initial;
        let pull: Pull | null = null;

        const reset = () => {
          pull = null;
          node.removeAttribute("data-pulling");
          node.removeAttribute("data-armed");
          node.style.removeProperty(offsetProperty);
        };

        const start = (event: TouchEvent) => {
          const touch = event.touches[0];

          if (
            args.blocked ||
            event.defaultPrevented ||
            event.touches.length !== 1 ||
            touch === undefined ||
            node.scrollTop > 0 ||
            !canStart(node, view, event)
          ) {
            return;
          }

          pull = { id: touch.identifier, x: touch.clientX, y: touch.clientY, distance: null };
        };

        const move = (event: TouchEvent) => {
          if (pull === null) return;

          const touch = event.touches[0];

          if (
            event.touches.length !== 1 ||
            touch?.identifier !== pull.id ||
            !event.cancelable ||
            event.defaultPrevented ||
            node.scrollTop > 0
          ) {
            return reset();
          }

          const dx = Math.abs(touch.clientX - pull.x);
          const dy = touch.clientY - pull.y;

          if (pull.distance === null) {
            if (Math.max(dx, Math.abs(dy)) < slop) return;

            if (dy <= dx) return reset();

            node.setAttribute("data-pulling", "");
          }

          if (dy <= 0) return reset();

          event.preventDefault();
          const { threshold } = args;
          const offset = dy / (1 + dy / threshold);
          pull.distance = dy;
          node.style.setProperty(offsetProperty, `${offset}px`);
          node.toggleAttribute("data-armed", dy >= threshold);
        };

        const end = (event: TouchEvent) => {
          if (pull === null) return;

          const touch = event.changedTouches[0];

          const released =
            pull.distance !== null &&
            pull.distance >= args.threshold &&
            event.touches.length === 0 &&
            touch?.identifier === pull.id &&
            touch.clientY - pull.y >= args.threshold &&
            node.scrollTop <= 0 &&
            !args.blocked &&
            !event.defaultPrevented;

          reset();

          if (released)
            Queue.offerUnsafe(queue, PullToRefreshEvents.RequestedRefresh({ reason: "pull" }));
        };

        const anotherTouch = () => {
          if (pull !== null) reset();
        };

        const scrolled = () => {
          if (pull !== null && node.scrollTop > 0) reset();
        };

        const visibilityChanged = () => {
          if (document.hidden) reset();
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const controller = new AbortController();
            const { signal } = controller;
            const passive = { signal, passive: true };

            node.addEventListener("touchstart", start, passive);
            node.addEventListener("touchmove", move, { signal, passive: false });
            node.addEventListener("touchend", end, passive);
            node.addEventListener("touchcancel", reset, passive);
            node.addEventListener("scroll", scrolled, passive);
            document.addEventListener("touchstart", anotherTouch, { ...passive, capture: true });
            document.addEventListener("visibilitychange", visibilityChanged, { signal });
            view.addEventListener("blur", reset, { signal });

            return controller;
          }),
          (controller) =>
            Effect.sync(() => {
              controller.abort();
              reset();
            }),
        );

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            args = next;
            reset();
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

/** Headless touch refresh and native button that both defer to the caller's refresh state. */
export const PullToRefreshNoDeps = Html.component({
  name: "PullToRefresh",
  props: PullToRefreshProps,
  model: Schema.Null,
  message: PullToRefreshEvents,
  events: PullToRefreshEvents,
}).make({
  init: () => null,
  update: ($, request) => ($.props.disabled || $.props.refreshing ? $.model : $.emit(request)),
  parts: (p) => {
    const { label, refreshing, disabled = false, threshold = 96 } = p.props;
    const blocked = disabled || refreshing;

    return {
      refreshing,
      root: p.part(["div", "section", "article"], (b) =>
        b.attrs({ "data-part": "root", "data-pull-to-refresh": "" }),
      ),
      viewport: p.part(["div", "section"], (b) =>
        b
          .attrs({
            "data-part": "viewport",
            [viewportAttribute]: "",
            "data-refreshing": refreshing ? "" : undefined,
            role: "region",
            "aria-label": label,
            "aria-busy": refreshing ? "true" : undefined,
            tabindex: "0",
          })
          .onMount(TrackPull({ blocked, threshold })),
      ),
      indicator: p.part(["div", "span"], (b) =>
        b
          .attrs({ "data-part": "indicator", "aria-hidden": "true" })
          .style({ "--pull-to-refresh-hold": `${threshold / 2}px` }),
      ),
      refresh: p.part("button", (b) =>
        b
          .attrs({
            "data-part": "refresh",
            type: "button",
            "aria-disabled": blocked ? "true" : undefined,
          })
          .on("click", PullToRefreshEvents.RequestedRefresh({ reason: "button" })),
      ),
      announcer: p.part(["div", "p", "span"], (b) =>
        b.attrs({ "data-part": "announcer", role: "status", "aria-atomic": "true" }),
      ),
    };
  },
});

/** PullToRefresh with no application Layers required. */
export const PullToRefresh = PullToRefreshNoDeps;
