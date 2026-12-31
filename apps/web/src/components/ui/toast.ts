import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { ToastProvider, type ToastItem } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import { circleAlert } from "./icons/circle-alert.ts";
import { circleCheck } from "./icons/circle-check.ts";
import { loaderCircle } from "./icons/loader-circle.ts";
import { x } from "./icons/x.ts";
import { buttonClasses } from "./internal/button-look.ts";
import { overlaySurface, TrackOverlayKeyboard } from "./internal/dialog-panel.ts";

const tones = {
  success: { icon: circleCheck, name: "Success", color: "text-accent" },
  danger: { icon: circleAlert, name: "Error", color: "text-danger" },
  loading: { icon: loaderCircle, name: "In progress", color: "text-muted" },
} satisfies Record<string, { icon: IconGlyph; name: string; color: string }>;

export type ToastTone = keyof typeof tones;

export const toastTones: ReadonlyArray<ToastTone> = ["success", "danger", "loading"];

const toneOf = (type: string | undefined) =>
  type === "success" || type === "danger" || type === "loading" ? tones[type] : undefined;

export type ToastOptions = {
  /**
   * Names the toast. Posting the same `id` again replaces it, so build it from
   * what the toast is about, such as `save-${chore.id}`.
   */
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /**
   * Leave it out for plain news. `danger` stays until dismissed and is
   * announced at once, `loading` stays until replaced, and the rest leave
   * after 5 seconds.
   */
  readonly tone?: ToastTone | undefined;
};

/**
 * The request that shows a toast, or replaces the one with the same `id`. Send
 * it to `Toasts` from any `update` below a `ToastRegion`:
 *
 * ```ts
 * $.send(Toasts, showToast({ id: "dinner", title: "Dinner moved to Friday", tone: "success" }));
 * ```
 *
 * A service outside the component tree posts the request's `toast` with the
 * kit's `Toaster`, and the app draws the kit's `ToasterRelay` among the
 * region's children.
 */
export const showToast = (options: ToastOptions) => {
  const { detail, id, title, tone } = options;

  return {
    _tag: "RequestedAdd" as const,
    toast: {
      id,
      title,
      description: detail,
      type: tone,
      timeout: tone === "danger" ? 0 : undefined,
      priority: tone === "danger" ? ("high" as const) : ("low" as const),
    },
  };
};

export const closeToast = (id: string) => ({ _tag: "RequestedClose" as const, id });

export const Toasts = ToastProvider;

const card = `@container/toast rounded-card text-start focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus ${overlaySurface}`;

const liveCard = [
  "[--fd-toast-offset:var(--toast-offset-y,0px)]",
  "absolute [inset-inline:0] [inset-block-end:0] z-1 pointer-events-auto",
  "[translate:var(--toast-swipe-movement-x,0px)_calc(var(--toast-swipe-movement-y,0px)-var(--fd-toast-offset)-var(--toast-index,0)*var(--fd-toast-gap))]",
  "transition-[translate,opacity] ease-out duration-menu motion-reduce:transition-opacity",
  "after:absolute after:[inset-inline:0] after:[inset-block-end:100%] after:[block-size:var(--fd-toast-gap)] after:content-['']",
  "data-[limited]:invisible data-starting-style:opacity-0 data-ending-style:z-0 data-ending-style:pointer-events-none data-ending-style:opacity-0 data-ending-style:duration-menu-exit",
  "starting:opacity-0 group-data-[instant]/toast-viewport:duration-0",
  "motion-safe:data-starting-style:[translate:0_calc(1rem-var(--fd-toast-offset))]",
  "motion-safe:data-ending-style:[translate:0_calc(0.5rem-var(--fd-toast-offset)-var(--toast-index,0)*var(--fd-toast-gap))]",
  "motion-safe:data-ending-style:data-[swipe-direction]:[--fd-toast-away-x:0px] motion-safe:data-ending-style:data-[swipe-direction]:[--fd-toast-away-y:0px]",
  "motion-safe:data-ending-style:data-[swipe-direction]:[translate:calc(var(--toast-swipe-movement-x,0px)+var(--fd-toast-away-x))_calc(var(--toast-swipe-movement-y,0px)+var(--fd-toast-away-y)-var(--fd-toast-offset)-var(--toast-index,0)*var(--fd-toast-gap))]",
  "motion-safe:data-ending-style:data-[swipe-direction=right]:[--fd-toast-away-x:calc(100%+1rem)]",
  "motion-safe:data-ending-style:data-[swipe-direction=left]:[--fd-toast-away-x:calc(-100%-1rem)]",
  "motion-safe:data-ending-style:data-[swipe-direction=down]:[--fd-toast-away-y:calc(100%+1rem)]",
  card,
].join(" ");

const stillCard = "relative [inline-size:100%] [translate:none]";

const viewport = [
  "group/toast-viewport fixed m-0 [block-size:0] [max-inline-size:none] overflow-visible border-0 [background:none] p-0 text-inherit pointer-events-none outline-none",
  "[inset-block-start:auto] [inset-inline-start:auto]",
  "[inset-inline-end:max(1rem,env(safe-area-inset-right))]",
  "[--fd-toast-gap:8px] [--toast-edge:1rem] max-sm:[--toast-edge:12px]",
  "[--toast-bottom:calc(var(--fd-toast-clearance,0px)+var(--keyboard-inset,0px)+max(var(--toast-edge),env(safe-area-inset-bottom)))]",
  "[inset-block-end:var(--toast-bottom)]",
  "[--toast-space:calc(100dvh-var(--toast-bottom)-max(var(--toast-edge),env(safe-area-inset-top))-2px)]",
  "[inline-size:min(calc(var(--fd-ui-spacing)*96),calc(100%_-_2rem))]",
  "[&:focus-visible>[data-toast-root]]:outline-3 [&:focus-visible>[data-toast-root]]:outline-offset-2 [&:focus-visible>[data-toast-root]]:outline-focus",
  "max-sm:[inset-inline:max(12px,env(safe-area-inset-left))_max(12px,env(safe-area-inset-right))]",
  "max-sm:[inline-size:auto]",
].join(" ");

const content = [
  "box-border grid grid-cols-[minmax(0,1fr)_auto] grid-rows-1 items-start gap-x-2 py-2 ps-4 pe-2",
  "@max-[13em]/toast:grid-rows-[auto_minmax(0,1fr)] @max-[13em]/toast:items-center @max-[13em]/toast:px-2 @max-[13em]/toast:pt-1",
].join(" ");

const liveContent = `${content} max-h-(--toast-space)`;

const dismissPosition = "col-start-2 row-start-1";

const dismissButton = `${buttonClasses({ variant: "quiet", disabled: false, pending: false })} min-w-target p-0 ${dismissPosition}`;

const ToastText = <M>(
  h: Html.H<M>,
  options: {
    readonly tone: string | undefined;
    readonly title: View.Element<M>;
    readonly detail: View.Element<M> | false;
  },
): View.Element<M> => {
  const tone = toneOf(options.tone);

  const spin =
    options.tone === "loading" ? "motion-safe:animate-spin motion-reduce:animate-busy" : "";

  return View.build(
    h.div.class(
      "flex min-h-0 min-w-0 max-h-full items-start gap-3 self-center py-1 @max-[13em]/toast:contents",
    ),
    [
      tone !== undefined &&
        h.span
          .key(tone.name)
          .class(
            `flex h-lh shrink-0 items-center @max-[13em]/toast:justify-self-start ${tone.color}`,
          )
          .children(
            h.span.class(`flex ${spin}`).children(Icon(h, { icon: tone.icon, label: tone.name })),
          ),
      h.div
        .class(
          "min-w-0 max-h-full overflow-clip wrap-anywhere data-[swipe-ignore]:overflow-y-auto data-[swipe-ignore]:overscroll-contain focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus @max-[13em]/toast:col-span-full @max-[13em]/toast:row-start-2",
        )
        .attr("data-toast-message", "")
        .children(h.div.children(options.title, options.detail)),
    ],
  );
};

const titleText = "m-0 block font-semibold";

const detailText = "m-0 block text-muted";

/**
 * A still picture of a toast, for showcases. It announces nothing and can't be
 * dismissed. To show a toast, send `showToast` to `Toasts`.
 */
export const ToastPreview = <M>(h: Html.H<M>, options: Omit<ToastOptions, "id">): View.Element<M> =>
  View.build(h.div.class(`${card} ${stillCard}`), [
    h.div.class(content).children(
      ToastText(h, {
        tone: options.tone,
        title: View.build(h.span.class(titleText).attr("dir", "auto"), [options.title]),
        detail:
          options.detail !== undefined &&
          View.build(h.span.class(detailText).attr("dir", "auto"), [options.detail]),
      }),
      h.span
        .class(
          `flex min-h-target min-w-target items-center justify-center text-accent ${dismissPosition}`,
        )
        .attr("aria-hidden", "true")
        .children(Icon(h, { icon: x })),
    ),
  ]);

const isRtl = (node: Element) =>
  node.ownerDocument.defaultView?.getComputedStyle(node).direction === "rtl";

const TrackTextDirection = Mount.makeStream(
  "TrackTextDirection",
  { args: {} },
  (node: HTMLElement) =>
    Stream.callback<boolean>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const send = () => Queue.offerUnsafe(queue, isRtl(node));
          const observer = new MutationObserver(send);

          for (let at: Element | null = node; at !== null; at = at.parentElement)
            observer.observe(at, { attributeFilter: ["dir"] });

          send();

          return observer;
        }),
        (observer) => Effect.sync(() => observer.disconnect()),
      ),
    ),
);

/** Only scrolling messages need a tab stop and their own vertical touch gestures. */
const watchMessage = (node: HTMLElement) => {
  const message = node.querySelector<HTMLElement>("[data-toast-message]");
  const body = message?.firstElementChild;
  const view = node.ownerDocument.defaultView;

  if (!message || !body || !view) return;

  const sizes = new view.ResizeObserver(() => {
    const scrolls = message.scrollHeight > message.clientHeight;

    message.toggleAttribute("data-swipe-ignore", scrolls);

    if (scrolls) message.tabIndex = 0;
    else message.removeAttribute("tabindex");
  });

  sizes.observe(message);
  sizes.observe(body);

  return sizes;
};

const dismissKeys = new Set(["Enter", " ", "Escape"]);

/**
 * Goes on an element inside a toast. A dismissal from the keyboard then has no
 * motion, and focus that would be left on the page goes to the region's
 * anchor, or to the open dialog.
 */
const TrackToastKeys = Mount.makeStream("TrackToastKeys", { args: {} }, (node: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const toast = node.parentElement;
        const viewport = toast?.parentElement;
        const document = node.ownerDocument;
        const sizes = watchMessage(node);
        const listening = new AbortController();
        const options = { capture: true, signal: listening.signal };
        let keyboard = false;

        const use = (next: boolean) => {
          keyboard = next;
          viewport?.toggleAttribute("data-instant", next);
        };

        document.defaultView?.addEventListener(
          "keydown",
          (event) => {
            const { key, target } = event;

            if (!(target instanceof Element) || toast?.contains(target) !== true) return;

            if (key === "Escape" || (dismissKeys.has(key) && target.closest("button") !== null))
              use(true);
          },
          options,
        );

        toast?.addEventListener("pointerdown", () => use(false), options);

        return () => {
          sizes?.disconnect();
          listening.abort();

          if (!keyboard) return;

          document.defaultView?.requestAnimationFrame(() => {
            viewport?.removeAttribute("data-instant");

            if (document.activeElement !== document.body) return;

            const dialog = document.querySelector<HTMLElement>(
              '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
            );

            const anchor = viewport?.parentElement?.parentElement?.querySelector<HTMLElement>(
              ":scope > [data-toast-anchor]",
            );

            (dialog ?? anchor)?.focus({ preventScroll: true });
          });
        };
      }),
      (stop) => Effect.sync(stop),
    ),
  ),
);

const maxVisible = 3;

const capacity = 6;

const displayTime = 5000;

/**
 * Measure the newest cards even while inert. Otherwise a hidden card measures
 * zero and repeatedly enters and leaves the stack at the fit boundary.
 * The kit remeasures width and content changes. Track height-only changes
 * here too, including text zoom and space taken by the keyboard.
 */
const TrackToastSpace = Mount.makeStream("TrackToastSpace", { args: {} }, (space: HTMLElement) =>
  Stream.callback<number>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const viewport = space.parentElement!;
        let previous = maxVisible;
        let cards: HTMLElement[] = [];

        const measure = () => {
          const gap = Number.parseFloat(getComputedStyle(space).getPropertyValue("--fd-toast-gap"));
          const room = space.getBoundingClientRect().height;
          const heights = cards.map((card) => card.getBoundingClientRect().height);
          let offset = 0;
          let limit = maxVisible;

          for (const [index, card] of cards.entries()) {
            card.style.setProperty("--fd-toast-offset", `${offset}px`);
            offset += heights[index]!;

            if (index > 0 && offset + index * gap > room) {
              limit = index;
              break;
            }
          }

          if (limit === previous) return;

          previous = limit;
          Queue.offerUnsafe(queue, limit);
        };

        const sizes = new ResizeObserver(measure);

        const refresh = () => {
          sizes.disconnect();
          sizes.observe(space);
          cards = Array.from(
            viewport.querySelectorAll<HTMLElement>(
              ":scope > [data-toast-root]:not([data-ending-style])",
            ),
          ).slice(0, maxVisible);

          for (const card of cards) sizes.observe(card);
          measure();
        };

        const changes = new MutationObserver(refresh);
        changes.observe(viewport, {
          childList: true,
          subtree: true,
          attributeFilter: ["data-ending-style"],
        });
        refresh();

        return () => {
          changes.disconnect();
          sizes.disconnect();
        };
      }),
      (stop) => Effect.sync(stop),
    ),
  ),
);

const Message = UiSchema.TaggedEnum({
  ChangedLimit: { limit: Schema.Finite },
  ChangedDirection: { rtl: Schema.Boolean },
  ChangedWidth: { phone: Schema.Boolean },
});

/**
 * Keep the provider in sync with the space available above the bottom edge
 * and the swipe directions supported by the viewport.
 */
const ToastLayout = Html.component({
  name: "ToastLayout",
  model: Schema.Struct({ rtl: Schema.Boolean, phone: Schema.Boolean, limit: Schema.Finite }),
  message: Message,
}).make({
  init: () => ({ rtl: false, phone: false, limit: maxVisible }),
  update: {
    ChangedDirection: ($, { rtl }) => $.evolve({ rtl }),
    ChangedWidth: ($, { phone }) => $.evolve({ phone }),
    ChangedLimit: ($, { limit }) => $.evolve({ limit }),
  },
  subscriptions: () => [
    HtmlSubscription.onMediaQuery("(width < 40rem)", (phone) => Message.ChangedWidth({ phone })),
  ],
  parts: (p, model) => {
    const end = model.rtl ? "left" : "right";

    return {
      limit: model.limit,
      space: p.part("span", (builder) =>
        builder.onMount(
          TrackToastSpace().pipe(Mount.map((limit) => Message.ChangedLimit({ limit }))),
        ),
      ),
      directions: model.phone ? ([end, "down"] as const) : ([end] as const),
      probe: p.part("span", (builder) =>
        builder.onMount(
          TrackTextDirection().pipe(Mount.map((rtl) => Message.ChangedDirection({ rtl }))),
        ),
      ),
    };
  },
});

/**
 * The kit counts down limited toasts too. Give timed messages five seconds
 * only while shown, and close excess messages one at a time, oldest first.
 */
const ToastQueue = Html.component({
  name: "ToastQueue",
  props: Schema.Struct({
    excess: Schema.Array(Schema.String),
    timers: Schema.Array(Schema.Struct({ id: Schema.String, limited: Schema.Boolean })),
  }),
  model: Schema.Null,
  message: ToastProvider.receives,
}).make({
  init: () => null,
  update: ($, request) => $.send(ToastProvider, request),
  subscriptions: ({ props }) => [
    ...props.timers.map(({ id, limited }) =>
      Subscription.make("ToastTimer", [id, limited], () =>
        Stream.make({
          _tag: "RequestedUpdate" as const,
          id,
          timeout: limited ? undefined : displayTime,
        }),
      ),
    ),
    ...props.excess
      .slice(-1)
      .map((id) =>
        Subscription.make("ToastQueue", id, () =>
          Stream.fromEffect(Effect.as(Effect.yieldNow, { _tag: "RequestedClose" as const, id })),
        ),
      ),
  ],
  view: () => View.text(""),
});

export type ToastRegionOptions<M, R> = {
  readonly children: ReadonlyArray<View.Input<M, R>>;
};

/**
 * Draws the app and, over it, the toasts its `update`s post. Use it once, around
 * the whole app, so a toast shows over whatever page is open.
 *
 * A toast says that something finished or failed. Use an `Alert` for news that
 * belongs beside the thing it is about, a `Field` for its own error, and a
 * confirm dialog for anything that needs an answer. A toast must never be the
 * only place that explains a failure someone has to fix.
 *
 * Up to three toasts show when space permits. Keep six in total, closing
 * the oldest waiting messages first and errors last. Set `--fd-toast-clearance`
 * around the region to keep the toasts above a bar at the bottom of the screen.
 */
export const ToastRegion = <M, R = never>(h: Html.H<M>, options: ToastRegionOptions<M, R>) =>
  ToastLayout(h, {
    view: (layout) =>
      ToastProvider(h, {
        props: { limit: layout.limit, timeout: 0, swipeDirections: layout.directions },
        view: (provider) => {
          const waiting = provider.toasts.filter(
            (toast) => toast.limited && toast.transitionStatus !== "ending",
          );

          const kept = [
            ...waiting.filter((toast) => toast.type === "danger"),
            ...waiting.filter((toast) => toast.type !== "danger"),
          ];

          const timers = provider.toasts.filter(
            (toast) =>
              toast.transitionStatus !== "ending" &&
              toast.type !== "loading" &&
              (toast.limited ? toast.timeout === displayTime : toast.timeout === undefined),
          );

          const draw = (toast: ToastItem) =>
            provider.root({ element: h.div.class(liveCard), toast }).children(
              h.div
                .class(liveContent)
                .onMount(TrackToastKeys())
                .children(
                  ToastText(h, {
                    tone: toast.type,
                    title: View.build(
                      provider.title({
                        element: h.span.class(titleText).attr("dir", "auto"),
                        toast,
                      }),
                      [toast.title ?? ""],
                    ),
                    detail:
                      toast.description !== undefined &&
                      View.build(
                        provider.description({
                          element: h.span.class(detailText).attr("dir", "auto"),
                          toast,
                        }),
                        [toast.description],
                      ),
                  }),
                  provider
                    .close({
                      element: h.button.class(dismissButton).attr("aria-label", "Dismiss"),
                      toast,
                    })
                    .children(Icon(h, { icon: x })),
                ),
            );

          return h.div.class("contents").children(
            h.span.class("sr-only").attrs({ tabindex: "-1", "data-toast-anchor": "" }),
            ...options.children,
            h.div
              .class("contents")
              .onMount(TrackOverlayKeyboard())
              .children(
                layout.probe(h.span.class("hidden")),
                provider
                  .viewport(h.div.class(viewport))
                  .children(
                    layout.space(
                      h.span
                        .class("invisible absolute bottom-0 h-[calc(var(--toast-space)+2px)] w-0")
                        .attr("aria-hidden", "true"),
                    ),
                    provider.toasts.map(draw),
                  ),
              ),
            ToastQueue(h, {
              props: {
                excess: kept.slice(capacity - layout.limit).map((toast) => toast.id),
                timers: timers.map(({ id, limited }) => ({ id, limited })),
              },
            }),
          );
        },
      }),
  });
