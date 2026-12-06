import { Mount } from "effect/ui";
import { Effect, Queue, Schema, Stream } from "effect";
import { CarouselMessage, CarouselProps, followsHeight, RotationHold } from "./carousel-state.ts";
import { axisSign, settleDuration } from "./internal/gesture.ts";
import { clampPosition, glide, rubberBand, unbandPosition } from "./internal/momentum.ts";
import { isSwiping, trackSwipe } from "./internal/swipe.ts";
import {
  directionalDestination,
  intersects,
  measureSnaps,
  nearestCopy,
  nearestSlide,
  rebasePosition,
  releaseSnap,
  resistedOffset,
  slideShift,
  stepSnap,
} from "./snaps.ts";
import type { SlideBox } from "./snaps.ts";

const TrackArgs = Schema.Struct({
  props: CarouselProps,
  direction: Schema.Literals(["ltr", "rtl"]),
  revision: Schema.Int,
  rotationBlocked: Schema.Boolean,
  rotationHeld: Schema.NullOr(RotationHold),
  intent: Schema.NullOr(
    Schema.Struct({
      from: Schema.Int,
      index: Schema.Int,
      step: Schema.Int,
      free: Schema.optional(Schema.Boolean),
    }),
  ),
});

type TrackArgs = typeof TrackArgs.Type;

type Motion = "idle" | "swiping" | "settling";

interface Slide {
  readonly id: string;
  readonly node: HTMLElement;
  readonly box: SlideBox;
  readonly height: number;
  shift: number;
}

interface Settle {
  readonly from: number;
  readonly to: number;
  readonly start: number;
  readonly duration: number;
}

const movementProperty = "--carousel-movement";

const shiftProperty = "--carousel-loop-offset";

const heightProperty = "--carousel-auto-height";

const durationProperty = "--carousel-settle-duration";

const rotationIntervalProperty = "--carousel-rotation-interval";

function arrowStep(key: string, horizontal: boolean, sign: number) {
  if (horizontal) {
    if (key === "ArrowLeft") return -sign;

    if (key === "ArrowRight") return sign;
  } else {
    if (key === "ArrowUp") return -1;

    if (key === "ArrowDown") return 1;
  }
}

function trackCarousel(
  node: HTMLElement,
  view: Window,
  initial: TrackArgs,
  send: (event: CarouselMessage) => void,
) {
  const document = node.ownerDocument;
  const root = node.closest<HTMLElement>("[data-carousel-root]");
  const track = node.querySelector<HTMLElement>(':scope > [data-part="track"]');

  if (root === null || track === null) return;

  const listening = new AbortController();
  const { signal } = listening;
  let args = initial;
  let size = 0;
  let slides: Slide[] = [];
  let observed: HTMLElement[] = [];
  let boxes: SlideBox[] = [];

  let geometry = measureSnaps([], 0, {
    align: "start",
    containScroll: true,
    slidesToScroll: 1,
    loop: false,
  });

  let measurement = "";
  let reported = "";
  let position = 0;
  let gestureBase = 0;
  let releaseSpeed: number | null = null;
  let frame: number | undefined;
  let measureFrame: number | undefined;
  let animation: Settle | null = null;
  let gliding = false;
  let caught = false;
  let freeRest = false;
  let requestedRest: { from: number; index: number } | null = null;
  let fadeTimer: number | undefined;
  const fadingOut = new Set<string>();
  let rotationTimer: number | undefined;
  let rotationFrame: number | undefined;
  let rotationCycle: "a" | "b" = "b";
  let hovered = root.matches(":hover");
  let focusPending = false;
  let held: RotationHold | null = initial.rotationHeld;
  let motion: Motion = "idle";

  const configured = () => args.props;
  const horizontal = () => configured().orientation !== "vertical";
  const sign = () => axisSign(horizontal() ? "horizontal" : "vertical", args.direction);
  const fading = () => configured().transition === "fade";
  const free = () => !fading() && configured().dragFree === true;

  const freeBounds = () => {
    if (geometry.period > 0) return;

    return configured().containScroll === false
      ? { min: geometry.snaps[0]?.offset ?? 0, max: geometry.snaps.at(-1)?.offset ?? 0 }
      : { min: 0, max: Math.max(0, (boxes.at(-1)?.end ?? 0) - size) };
  };

  const canGlide = () => {
    const bounds = freeBounds();

    return bounds === undefined || bounds.max > bounds.min;
  };

  const looping = () =>
    (fading() ? configured().loop === true : geometry.period > 0) && geometry.snaps.length > 1;

  const current = () => Math.max(0, Math.min(configured().index, configured().slides.length - 1));
  const slot = () => geometry.bySlide[current()] ?? 0;
  const target = () => geometry.snaps[slot()]?.offset ?? 0;

  const fadeDuration = () => {
    if (fading())
      track.style.setProperty(durationProperty, (document.hidden ? 0 : settleDuration(0)) + "ms");
    else track.style.removeProperty(durationProperty);
  };

  const show = (next: number) => {
    position = next;
    const fade = fading();
    const axis = sign();
    const selected = current();
    track.style.setProperty(movementProperty, (fade ? 0 : -next * axis) + "px");

    const visible: number[] = [];
    let height = 0;

    slides.forEach((slide, index) => {
      const shift = fade ? 0 : slideShift(slide.box, next, size, geometry.period);

      if (shift !== slide.shift) {
        slide.shift = shift;
        slide.node.style.setProperty(shiftProperty, shift * axis + "px");
      }

      if (
        fade
          ? index === selected || fadingOut.has(slide.id)
          : intersects(slide.box, shift, next, size)
      ) {
        visible.push(index);
        height = Math.max(height, slide.height);
      }
    });

    if (followsHeight(configured())) {
      const value = height + "px";

      if (node.style.getPropertyValue(heightProperty) !== value)
        node.style.setProperty(heightProperty, value);
    }

    const key = visible.join(",");

    if (key !== reported) {
      reported = key;
      send(CarouselMessage.ChangedVisibility({ visible }));
    }
  };

  const rotationHold = (): RotationHold | null => {
    if (swipe.prefersReducedMotion()) return "reduced-motion";

    if (size > 0 && !looping() && slot() >= geometry.snaps.length - 1) return "end";

    return null;
  };

  const hold = (next: RotationHold | null) => {
    if (held === next) return;
    held = next;
    send(CarouselMessage.ChangedRotationHold({ held }));
  };

  const clearRotationProgress = () => {
    if (rotationFrame !== undefined) view.cancelAnimationFrame(rotationFrame);
    rotationFrame = undefined;
    root.removeAttribute("data-rotation-cycle");
    root.style.removeProperty(rotationIntervalProperty);
  };

  /** Coalesce re-arms before paint so they publish one change of animation name. */
  const showRotationProgress = (interval: number) => {
    if (rotationFrame !== undefined) view.cancelAnimationFrame(rotationFrame);
    rotationFrame = view.requestAnimationFrame(() => {
      rotationFrame = undefined;
      rotationCycle = rotationCycle === "a" ? "b" : "a";
      root.style.setProperty(rotationIntervalProperty, interval + "ms");
      root.setAttribute("data-rotation-cycle", rotationCycle);
    });
  };

  const armRotation = () => {
    view.clearTimeout(rotationTimer);
    rotationTimer = undefined;

    if (configured().playing !== true || args.rotationBlocked || focusPending) {
      hold(null);
      clearRotationProgress();

      return;
    }

    const reason = rotationHold();
    hold(reason);

    const paused =
      document.hidden ||
      (configured().pauseOnHover !== false && hovered) ||
      size === 0 ||
      caught ||
      motion !== "idle";

    if (reason !== null || paused) {
      clearRotationProgress();

      return;
    }

    const interval = Math.min(configured().interval ?? 5000, 2147483647);

    rotationTimer = view.setTimeout(() => {
      if (rotationHold() === null && !document.hidden) {
        const next = stepSnap(slot(), 1, geometry.snaps.length, looping());
        const index = geometry.snaps[next]?.index;

        if (index !== undefined)
          send(CarouselMessage.Navigated({ from: current(), index, reason: "autoplay", step: 1 }));
      }

      armRotation();
    }, interval);
    showRotationProgress(interval);
  };

  const changedMotion = (next: Motion) => {
    if (motion !== next) {
      motion = next;
      send(CarouselMessage.ChangedMotion({ motion }));
    }

    armRotation();
  };

  const stop = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;
    animation = null;
    gliding = false;
    view.clearTimeout(fadeTimer);
    fadeTimer = undefined;
  };

  const tick = (now: number) => {
    if (animation === null) return;
    const { from, to, start, duration } = animation;
    const progress = Math.max(0, Math.min(1, (now - start) / duration));

    if (progress >= 1) {
      stop();
      show(target());
      changedMotion("idle");

      return;
    }

    show(from + (to - from) * (1 - (1 - progress) ** 3));
    frame = view.requestAnimationFrame(tick);
  };

  const settle = (speed: number, fadeChanged = false, destination?: number) => {
    const fadePending = fadeTimer !== undefined;
    freeRest = false;
    requestedRest = null;
    stop();

    if (swipe.prefersReducedMotion() || document.hidden || size === 0) {
      fadingOut.clear();
      show(target());
      changedMotion("idle");

      return;
    }

    if (fading()) {
      show(target());

      if (!fadeChanged && !fadePending) {
        changedMotion("idle");

        return;
      }

      changedMotion("settling");
      fadeTimer = view.setTimeout(() => {
        fadeTimer = undefined;

        fadingOut.clear();
        show(target());

        if (motion === "settling") changedMotion("idle");
      }, settleDuration(0));

      return;
    }

    const to = destination ?? nearestCopy(target(), position, geometry.period);

    if (Math.abs(to - position) < 0.01) {
      show(target());
      changedMotion("idle");

      return;
    }

    animation = {
      from: position,
      to,
      start: view.performance.now(),
      duration: settleDuration(speed),
    };
    changedMotion("settling");
    frame = view.requestAnimationFrame(tick);
  };

  const finishGlide = (rest: number) => {
    stop();
    freeRest = true;
    show(rest);
    const from = current();
    const index = nearestSlide(boxes, rest, size, configured().align ?? "start", geometry.period);
    requestedRest = from === index ? null : { from, index };

    if (requestedRest !== null) send(CarouselMessage.FinishedGlide(requestedRest));
    changedMotion("idle");
  };

  const coast = (speed: number) => {
    stop();
    const bounds = freeBounds();

    if (swipe.prefersReducedMotion()) {
      finishGlide(bounds === undefined ? position : clampPosition(position, bounds));

      return;
    }

    const path = glide(position, speed, size, bounds);

    if (path.duration === 0) {
      finishGlide(path.at(0));

      return;
    }

    const start = view.performance.now();

    const advance = (now: number) => {
      const elapsed = now - start;

      if (elapsed >= path.duration || swipe.prefersReducedMotion()) {
        finishGlide(path.at(path.duration));

        return;
      }

      show(path.at(elapsed));
      frame = view.requestAnimationFrame(advance);
    };

    gliding = true;
    changedMotion("settling");
    frame = view.requestAnimationFrame(advance);
  };

  const gesturesDisabled = () => node.hasAttribute("data-carousel-gestures-disabled");

  const swipe = trackSwipe(node, view, {
    horizontal,
    size: () => size,
    mouse: () => configured().mouse === true,
    wheel: () => configured().wheel !== false,
    blocked: () =>
      gesturesDisabled() ||
      releaseSpeed !== null ||
      size === 0 ||
      document.hidden ||
      (free() ? !canGlide() : geometry.snaps.length < 2),
    candidate: () => {
      if (!gliding) return;
      stop();
      caught = true;
      freeRest = true;
      changedMotion("idle");
    },
    abandoned: () => {
      if (!caught) return;
      caught = false;
      const bounds = freeBounds();

      if (bounds !== undefined && clampPosition(position, bounds) !== position) coast(0);
      else finishGlide(position);
    },
    start: () => {
      if (!fading()) stop();
      caught = false;
      freeRest = false;
      requestedRest = null;
      const bounds = free() ? freeBounds() : undefined;
      gestureBase = bounds === undefined ? position : unbandPosition(position, bounds, size);
      changedMotion("swiping");
    },
    move: ({ last }) => {
      if (fading() || gesturesDisabled()) return;
      const next = gestureBase - last.position * sign();

      if (free()) {
        const bounds = freeBounds();
        show(bounds === undefined ? next : rubberBand(next, bounds, size));

        return;
      }

      const limit = geometry.snaps.at(-1)?.offset ?? 0;
      show(
        geometry.period ? next : resistedOffset(next, geometry.snaps[0]?.offset ?? 0, limit, size),
      );
    },
    cancel: () => settle(0),
    release: (gesture, speed) => {
      if (gesturesDisabled()) {
        settle(0);

        return;
      }

      if (free() && gesture.kind === "swipe") {
        coast(-speed * sign());

        return;
      }

      releaseSpeed = speed;

      const next = releaseSnap({
        origin: fading() ? target() : gestureBase,
        snaps: geometry.snaps,
        period: fading() && looping() ? geometry.snaps.length : geometry.period,
        size: fading() ? 1 : size,
        movement: (-gesture.last.position * sign()) / (fading() ? Math.max(1, size) : 1),
        speed: gesture.kind === "swipe" ? -speed * sign() : 0,
        skipSnaps: configured().skipSnaps === true,
        fade: fading(),
      });

      send(
        CarouselMessage.Navigated({
          from: current(),
          index: next === slot() ? null : (geometry.snaps[next]?.index ?? null),
          reason: gesture.kind,
          step: 0,
        }),
      );
    },
  });

  const measure = (rebase: boolean, reset = false) => {
    const nodes = Array.from(track.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.dataset["part"] === "slide",
    );

    if (nodes.length !== configured().slides.length || document.hidden) return;
    const viewport = node.getBoundingClientRect();
    const nextSize = horizontal() ? viewport.width : viewport.height;

    if (nextSize === 0) {
      if (size > 0) {
        size = 0;
        caught = false;
        swipe.clear();
        releaseSpeed = null;
        stop();
        fadingOut.clear();
        changedMotion("idle");
      }

      return;
    }

    const ids = configured().slides.map(({ id }) => id);
    const rect = track.getBoundingClientRect();
    const shifts = new Map(slides.map((slide) => [slide.node, slide.shift]));

    const nextSlides = nodes.map((child, index) => {
      const bounds = child.getBoundingClientRect();
      const shift = reset ? 0 : (shifts.get(child) ?? 0);

      const start = horizontal()
        ? sign() > 0
          ? bounds.left - rect.left
          : rect.right - bounds.right
        : bounds.top - rect.top;

      const extent = horizontal() ? bounds.width : bounds.height;

      const box = fading()
        ? { start: index, end: index + 1 }
        : { start: start - shift, end: start - shift + extent };

      return { id: ids[index]!, node: child, shift, box, height: bounds.height };
    });

    if (
      nodes.length !== observed.length ||
      nodes.some((child, index) => child !== observed[index])
    ) {
      for (const child of observed) observer.unobserve(child);

      for (const child of nodes) observer.observe(child);
      observed = nodes;
    }

    const nextBoxes = nextSlides.map(({ box }) => box);

    const unchanged =
      nextSize === size &&
      nextBoxes.length === boxes.length &&
      nextBoxes.every(
        (box, index) =>
          Math.abs(box.start - boxes[index]!.start) < 0.01 &&
          Math.abs(box.end - boxes[index]!.end) < 0.01,
      );

    const previousBoxes = boxes;
    const previousPeriod = geometry.period;
    const firstMeasurement = size === 0;
    slides = nextSlides;
    boxes = nextBoxes;
    size = nextSize;
    const props = configured();

    geometry = measureSnaps(boxes, fading() ? 1 : size, {
      align: props.align ?? "start",
      containScroll: props.containScroll !== false,
      slidesToScroll: fading() ? 1 : (props.slidesToScroll ?? 1),
      loop: !fading() && props.loop === true,
    });

    const data = {
      ids,
      stops: geometry.snaps.map(({ index }) => index),
      bySlide: geometry.bySlide,
      loop: looping(),
    };

    const key = JSON.stringify(data);

    const changed = measurement !== key;

    if (changed) {
      measurement = key;
      send(CarouselMessage.MeasuredSlides(data));
    }

    if (firstMeasurement || reset) {
      stop();
      freeRest = false;
      requestedRest = null;
      show(target());
      changedMotion("idle");
    } else if (rebase) {
      if (motion === "idle") {
        if (freeRest) {
          const bounds = freeBounds();

          const rebased = unchanged
            ? position
            : rebasePosition(position, previousBoxes, boxes, previousPeriod, geometry.period);

          show(unchanged || bounds === undefined ? rebased : clampPosition(rebased, bounds));
        } else {
          show(target());
        }
      } else if (!unchanged && !fading()) {
        const resized = rebasePosition(
          position,
          previousBoxes,
          boxes,
          previousPeriod,
          geometry.period,
        );

        const limits = free()
          ? freeBounds()
          : {
              min: geometry.snaps[0]?.offset ?? 0,
              max: geometry.snaps.at(-1)?.offset ?? 0,
            };

        const from =
          geometry.period > 0 || limits === undefined ? resized : clampPosition(resized, limits);

        gestureBase += from - position;
        const aimedAt = animation?.to;

        const destination =
          aimedAt === undefined
            ? undefined
            : nearestCopy(
                target(),
                rebasePosition(aimedAt, previousBoxes, boxes, previousPeriod, geometry.period),
                geometry.period,
              );

        show(from);

        if (gliding) finishGlide(from);
        else if (motion === "settling") settle(0, false, destination);
      } else if (followsHeight(props)) {
        show(position);
      }

      if (changed) armRotation();
    }
  };

  const observer = new ResizeObserver(() => {
    if (!followsHeight(configured())) {
      measure(true);

      return;
    }

    measureFrame ??= view.requestAnimationFrame(() => {
      measureFrame = undefined;
      measure(true);
    });
  });

  const mutations = new MutationObserver(() => measure(true));

  const keydown = (event: KeyboardEvent) => {
    const element = event.target;

    if (
      !(element instanceof HTMLElement) ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      element.closest("[data-carousel-root]") !== root ||
      element.closest("input, select, textarea, [contenteditable], [role=textbox]") !== null
    )
      return;

    const tab = element.closest<HTMLElement>('[data-part="indicator"]');
    const step = arrowStep(event.key, horizontal(), sign());
    let next: number;
    let reason: "indicator" | "keyboard";

    if (tab !== null) {
      const tabSlot = geometry.snaps.findIndex(
        ({ index }) => String(index) === tab.dataset["carouselIndex"],
      );

      if (tabSlot < 0) return;

      if (event.key === "Home") next = 0;
      else if (event.key === "End") next = geometry.snaps.length - 1;
      else if (step !== undefined) next = stepSnap(tabSlot, step, geometry.snaps.length, true);
      else return;
      reason = "indicator";
    } else {
      if (element !== root || !configured().keyboard || step === undefined) return;
      next = stepSnap(slot(), step, geometry.snaps.length, looping());
      reason = "keyboard";
    }

    const index = geometry.snaps[next]?.index;

    if (index === undefined) return;
    event.preventDefault();
    event.stopPropagation();

    if (tab !== null)
      tab.parentElement?.querySelector<HTMLElement>(`[data-carousel-index="${index}"]`)?.focus();

    if (next !== slot())
      send(
        CarouselMessage.Navigated({
          from: current(),
          index,
          reason,
          step: reason === "keyboard" ? (step ?? 0) : 0,
        }),
      );
  };

  const onFocus = (event: FocusEvent) => {
    if (
      args.rotationBlocked ||
      focusPending ||
      !(event.target instanceof Element) ||
      !event.target.matches(":focus-visible")
    )
      return;

    focusPending = true;
    armRotation();
    send(CarouselMessage.FocusedWithin());
  };

  const setHovered = (next: boolean) => {
    const changed = hovered !== next;
    hovered = next;

    if (changed && configured().pauseOnHover !== false) armRotation();
  };

  const onEnter = (event: PointerEvent) => {
    if (event.pointerType !== "touch") setHovered(true);
  };

  const onLeave = () => setHovered(false);

  const visibility = () => {
    if (fading()) fadeDuration();

    if (document.hidden) {
      caught = false;
      swipe.clear();
      releaseSpeed = null;
      stop();
      fadingOut.clear();

      if (!freeRest) show(target());
      changedMotion("idle");
    } else {
      measure(true);
      armRotation();
    }
  };

  const reduced = () => {
    armRotation();

    if (!gliding && motion === "settling" && swipe.prefersReducedMotion()) settle(0);
  };

  root.addEventListener("keydown", keydown, { signal });
  root.addEventListener("focusin", onFocus, { signal });
  root.addEventListener("pointerenter", onEnter, { signal });
  root.addEventListener("pointerleave", onLeave, { signal });
  document.addEventListener("visibilitychange", visibility, { signal });
  swipe.reducedMotionChanges.addEventListener("change", reduced, { signal });
  observer.observe(node);
  mutations.observe(track, { childList: true });
  fadeDuration();
  reduced();
  measure(false);

  return {
    sync: (next: TrackArgs) => {
      const previous = args;
      const selection = current();
      const previousTarget = target();
      const wasLooping = geometry.period > 0;
      const previousSlides = configured().slides;

      const axisChanged =
        previous.direction !== next.direction ||
        previous.props.orientation !== next.props.orientation ||
        previous.props.transition !== next.props.transition;

      const heightChanged = followsHeight(previous.props) !== followsHeight(next.props);

      const layoutChanged =
        previous.props.dragFree !== next.props.dragFree ||
        previous.props.align !== next.props.align ||
        previous.props.containScroll !== next.props.containScroll ||
        previous.props.slidesToScroll !== next.props.slidesToScroll ||
        previous.props.loop !== next.props.loop ||
        previousSlides.length !== next.props.slides.length ||
        previousSlides.some(({ id }, index) => next.props.slides[index]?.id !== id);

      const gesture = swipe.current();

      const handsOff =
        (gesture?.kind === "swipe" && gesture.mouse && next.props.mouse !== true) ||
        (gesture?.kind === "wheel" && next.props.wheel === false);

      const rotationChanged =
        previous.props.playing !== next.props.playing ||
        previous.rotationBlocked !== next.rotationBlocked ||
        previous.props.pauseOnHover !== next.props.pauseOnHover ||
        previous.props.interval !== next.props.interval;

      args = next;

      if (next.rotationBlocked) focusPending = false;

      if (axisChanged) {
        for (const slide of slides) slide.node.style.removeProperty(shiftProperty);
        fadeDuration();
        fadingOut.clear();
      }

      if (heightChanged && !followsHeight(next.props)) node.style.removeProperty(heightProperty);

      if (axisChanged || layoutChanged) measure(false, axisChanged);
      else if (heightChanged) measure(true);

      const previousId = previousSlides[selection]?.id;
      const indexChanged = selection !== current();
      const selectionChanged = previousId !== configured().slides[current()]?.id;
      const acknowledged = previous.revision !== next.revision && releaseSpeed !== null;

      if (axisChanged || layoutChanged || indexChanged || handsOff) {
        caught = false;
        swipe.clear();
      }

      const intent = next.intent;

      if (
        axisChanged ||
        layoutChanged ||
        (previous.revision !== next.revision &&
          !(
            intent?.free &&
            intent.from === requestedRest?.from &&
            intent.index === requestedRest.index
          ))
      ) {
        requestedRest = null;
      }

      if (indexChanged && requestedRest?.from === selection && requestedRest.index === current()) {
        requestedRest = null;
        show(position);
        armRotation();

        return;
      }

      if (axisChanged) releaseSpeed = null;

      if (layoutChanged && !axisChanged && !selectionChanged && animation !== null) {
        const to = nearestCopy(target(), animation.to, geometry.period);
        const shift = to - animation.to;
        animation = { ...animation, from: animation.from + shift, to };
        show(position + shift);
      }

      if (
        !axisChanged &&
        (selectionChanged ||
          acknowledged ||
          (layoutChanged && gliding) ||
          (isSwiping(gesture) && (handsOff || layoutChanged)))
      ) {
        const speed = releaseSpeed ?? 0;
        releaseSpeed = null;

        const step =
          previous.revision !== next.revision &&
          intent?.from === selection &&
          intent.index === current()
            ? intent.step
            : 0;

        const period = geometry.period;

        const anchor =
          animation !== null && Math.sign(animation.to - animation.from) === step && !layoutChanged
            ? animation.to
            : nearestCopy(previousTarget, position, period);

        const destination =
          step !== 0 && period > 0 && indexChanged && !layoutChanged
            ? directionalDestination(anchor, previousTarget, target(), step, period)
            : undefined;

        if (wasLooping && period === 0 && layoutChanged) {
          const min = geometry.snaps[0]?.offset ?? 0;
          const max = geometry.snaps.at(-1)?.offset ?? 0;
          show(Math.max(min, Math.min(max, position)));
        }

        if (fading() && selectionChanged && previousId !== undefined && size > 0) {
          if (configured().slides.some(({ id }) => id === previousId)) fadingOut.add(previousId);
        }

        settle(speed, selectionChanged, destination);
      } else if (rotationChanged || layoutChanged) {
        if (layoutChanged && (fading() || motion === "idle")) {
          freeRest = false;
          show(target());
        }

        armRotation();
      }
    },
    dispose: () => {
      listening.abort();
      swipe.dispose();
      observer.disconnect();

      if (measureFrame !== undefined) view.cancelAnimationFrame(measureFrame);
      mutations.disconnect();
      stop();
      view.clearTimeout(rotationTimer);
      clearRotationProgress();
      node.style.removeProperty(heightProperty);
      track.style.removeProperty(movementProperty);
      track.style.removeProperty(durationProperty);

      for (const slide of slides) slide.node.style.removeProperty(shiftProperty);
    },
  };
}

/** Measure and animate a single viewport and report browser input and visibility. */
export const TrackCarousel = Mount.makeStream(
  "TrackCarousel",
  { args: TrackArgs },
  (node: HTMLElement, initial, changes) =>
    Stream.callback<CarouselMessage>((queue) =>
      Effect.gen(function* () {
        const view = node.ownerDocument.defaultView;

        if (view === null) return;

        const controller = yield* Effect.acquireRelease(
          Effect.sync(() =>
            trackCarousel(node, view, initial, (event) => Queue.offerUnsafe(queue, event)),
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
