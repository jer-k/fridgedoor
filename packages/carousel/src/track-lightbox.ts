import { Mount } from "@effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { lightboxGestures } from "./lightbox-gestures.ts";
import { fitSize, zoomLimit } from "./lightbox-math.ts";
import { LightboxMessage, LightboxSlide, ZoomAction } from "./lightbox-state.ts";

const Args = Schema.Struct({
  open: Schema.Boolean,
  index: Schema.Natural,
  count: Schema.Natural,
  slide: Schema.NullOr(LightboxSlide),
  openTrigger: Schema.NullOr(Schema.String),
  closeTrigger: Schema.NullOr(Schema.String),
  pending: Schema.NullOr(Schema.Natural),
  maxZoom: Schema.optional(Schema.Finite),
  shortcut: Schema.Struct({ revision: Schema.Natural, action: ZoomAction }),
});

type Args = typeof Args.Type;

function inverseTransform(base: DOMRect, destination: DOMRect) {
  const x = destination.x + destination.width / 2 - (base.x + base.width / 2);
  const y = destination.y + destination.height / 2 - (base.y + base.height / 2);

  return `translate(${x}px, ${y}px) scale(${destination.width / base.width}, ${destination.height / base.height})`;
}

function trackLightbox(
  popup: HTMLElement,
  view: Window,
  initial: Args,
  send: (msg: LightboxMessage) => void,
) {
  const root = popup.closest<HTMLElement>("[data-lightbox-root]");
  const viewport = popup.querySelector<HTMLElement>("[data-lightbox-viewport]");
  const backdrop = root?.querySelector<HTMLElement>("[data-lightbox-backdrop]") ?? undefined;

  if (root === null || viewport === null) return;

  let args = initial;
  let gestures: ReturnType<typeof lightboxGestures> | undefined;
  let observer: ResizeObserver | undefined;
  let frame: number | undefined;
  let animations: Animation[] = [];
  const reduced = () => view.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const photo = () =>
    Array.from(viewport.querySelectorAll<HTMLElement>("[data-lightbox-photo]")).find(
      (node) => node.dataset["lightboxPhoto"] === args.slide?.id,
    );

  const triggerRect = (id: string | null) => {
    if (id === null) return;
    const host = root.getRootNode();

    const trigger =
      host instanceof Document || host instanceof ShadowRoot ? host.getElementById(id) : null;

    const box = trigger?.getBoundingClientRect();

    if (box !== undefined && box.width > 0 && box.height > 0) return box;
  };

  const cancelTransition = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;

    for (const animation of animations) {
      animation.onfinish = null;
      animation.cancel();
    }

    animations = [];
    root.removeAttribute("data-lightbox-transition");
  };

  const finishTransition = (opening: boolean) => {
    if (opening) cancelTransition();
    else send(LightboxMessage.FinishedExitAnimation());
  };

  const transition = (opening: boolean) => {
    const origin = opening ? triggerRect(args.openTrigger) : undefined;
    const image = photo();
    const current = image?.getBoundingClientRect();
    const alpha = image === undefined ? "1" : view.getComputedStyle(image).opacity;
    const backgroundAlpha = backdrop === undefined ? "1" : view.getComputedStyle(backdrop).opacity;
    cancelTransition();

    if (reduced() || (!opening && (image === undefined || !current?.width))) {
      finishTransition(opening);

      return;
    }

    root.setAttribute("data-lightbox-transition", opening ? "opening" : "closing");

    const play = () => {
      frame = undefined;

      if (reduced()) {
        finishTransition(opening);

        return;
      }

      const element = photo();
      const parent = element?.parentElement?.getBoundingClientRect();
      const target = opening ? origin : triggerRect(args.closeTrigger);

      const fitted =
        args.slide === null ? undefined : fitSize(args.slide, viewport.getBoundingClientRect());

      if (
        element === undefined ||
        parent === undefined ||
        fitted === undefined ||
        !fitted.width ||
        !fitted.height
      ) {
        finishTransition(opening);

        return;
      }

      const base = new DOMRect(
        parent.x + (parent.width - fitted.width) / 2,
        parent.y + (parent.height - fitted.height) / 2,
        fitted.width,
        fitted.height,
      );

      const from = opening ? target : current;
      const to = opening ? base : target;
      const transform = from !== undefined && to !== undefined && from.width > 0;

      const options: KeyframeAnimationOptions = {
        duration: 240,
        easing: "cubic-bezier(0.2, 0.75, 0.3, 1)",
        fill: "both",
      };

      const keyframes = transform
        ? [
            { transform: inverseTransform(base, from), opacity: opening ? 1 : alpha },
            { transform: inverseTransform(base, to), opacity: 1 },
          ]
        : [{ opacity: opening ? 0 : alpha }, { opacity: opening ? 1 : 0 }];

      const animation = element.animate(keyframes, options);
      animations.push(animation);

      if (backdrop !== undefined)
        animations.push(
          backdrop.animate(
            [{ opacity: opening ? 0 : backgroundAlpha }, { opacity: opening ? 1 : 0 }],
            options,
          ),
        );

      animation.onfinish = () => finishTransition(opening);
    };

    if (opening) frame = view.requestAnimationFrame(play);
    else play();
  };

  const page = (step: number) => {
    const direction = viewport.closest<HTMLElement>("[data-carousel-root]")?.dir === "rtl" ? -1 : 1;
    const index = args.index + step * direction;

    if (index >= 0 && index < args.count)
      send(LightboxMessage.Navigated({ index, reason: "keyboard" }));
  };

  const refresh = () => {
    const node = photo();
    const slide = args.slide;
    const area = viewport.getBoundingClientRect();

    if (node === undefined || slide === null || area.width === 0 || area.height === 0) {
      gestures?.refresh(null);

      return;
    }

    const fitted = fitSize(slide, area);
    gestures?.refresh({
      id: slide.id,
      node,
      fitted,
      viewport: area,
      limit: zoomLimit(slide, fitted, args.maxZoom),
    });
  };

  const opened = () => {
    gestures = lightboxGestures(popup, root, viewport, view, reduced, send, page);
    observer = new ResizeObserver(refresh);
    observer.observe(viewport);
    send(LightboxMessage.PresentedPhoto({ index: args.index }));
    refresh();
    transition(true);
  };

  const detach = () => {
    observer?.disconnect();
    observer = undefined;
    gestures?.dispose();
    gestures = undefined;
  };

  if (initial.open) opened();
  else finishTransition(false);

  return {
    sync: (next: Args) => {
      const previous = args;
      args = next;

      if (previous.open && !next.open) {
        detach();
        transition(false);

        return;
      }

      if (!previous.open && next.open) {
        opened();

        return;
      }

      if (!next.open) return;

      if (previous.index !== next.index || previous.slide?.id !== next.slide?.id) {
        cancelTransition();
        send(LightboxMessage.PresentedPhoto({ index: next.index }));
        refresh();
      } else if (
        previous.maxZoom !== next.maxZoom ||
        previous.slide?.width !== next.slide?.width ||
        previous.slide?.height !== next.slide?.height
      ) {
        refresh();
      }

      if (next.pending !== null && next.pending !== next.index)
        send(LightboxMessage.DeclinedNavigation({ index: next.pending }));

      if (previous.shortcut.revision !== next.shortcut.revision)
        gestures?.shortcut(next.shortcut.action);
    },
    dispose: () => {
      cancelTransition();
      detach();
    },
  };
}

/** Track a mounted Dialog popup and tear down its photo interactions on close. */
export const TrackLightbox = Mount.makeStream(
  "TrackLightbox",
  { args: Args },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<LightboxMessage>((queue) =>
      Effect.gen(function* () {
        const view = node.ownerDocument.defaultView;

        if (view === null) return;

        const controller = yield* Effect.acquireRelease(
          Effect.sync(() =>
            trackLightbox(node, view, initial, (message) => Queue.offerUnsafe(queue, message)),
          ),
          (controller) => Effect.sync(() => controller?.dispose()),
        );

        if (controller === undefined) return;
        yield* Stream.runForEach(changes, (next) => Effect.sync(() => controller.sync(next))).pipe(
          Effect.forkScoped,
        );
      }),
    ),
);
