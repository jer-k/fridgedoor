import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

/** Accessible labels and optional speed in CSS pixels per second. */
export const MarqueeProps = Schema.Struct({
  label: Schema.String,
  pauseLabel: Schema.String,
  resumeLabel: Schema.String,
  speed: Schema.optional(Schema.Finite.check(Schema.isGreaterThan(0))),
});

/** Configuration for a single horizontal strip of informational content. */
export type MarqueeProps = typeof MarqueeProps.Type;

const Message = UiSchema.TaggedEnum({
  ChangedAvailability: { overflow: Schema.Boolean, reducedMotion: Schema.Boolean },
  InteractedWithViewport: {},
  ClickedToggle: {},
});

type Message = typeof Message.Type;

const TrackArgs = {
  paused: Schema.Boolean,
  speed: Schema.Finite,
};

const TrackMarquee = Mount.makeStream(
  "TrackMarquee",
  { args: TrackArgs },
  (content: HTMLElement, initial, changes) =>
    Stream.callback<Message>((queue) =>
      Effect.gen(function* () {
        const viewport = content.parentElement;
        const document = content.ownerDocument;
        const view = document.defaultView;

        if (view === null || !viewport?.hasAttribute("data-marquee-viewport")) return;

        const preference = view.matchMedia("(prefers-reduced-motion: reduce)");
        const listeners = new AbortController();
        const { signal } = listeners;
        let args = initial;
        let lastAvailability: { overflow: boolean; reducedMotion: boolean } | undefined;
        let intersecting = false;
        let pendingPause = false;
        let maximum = 0;
        let direction = 1;
        let position = 0;
        let written = 0;
        let frame: number | undefined;
        let lastTime: number | undefined;
        let disposed = false;

        const stop = () => {
          if (frame !== undefined) view.cancelAnimationFrame(frame);
          frame = undefined;
          lastTime = undefined;
        };

        /** Keep fractional progress without reading layout in the frame loop. */
        const advance = (time: number) => {
          if (lastTime !== undefined) {
            const distance = (args.speed * Math.min(time - lastTime, 50)) / 1000;
            position = Math.min(maximum, Math.max(0, position + direction * distance));

            if (position === maximum) direction = -1;
            else if (position === 0) direction = 1;

            const offset = Math.round(position);

            if (offset !== written) {
              viewport.scrollLeft = offset;
              written = offset;
            }
          }

          lastTime = time;
          frame = view.requestAnimationFrame(advance);
        };

        const syncPlayback = () => {
          const active =
            !disposed &&
            maximum > 0 &&
            intersecting &&
            !document.hidden &&
            !preference.matches &&
            !args.paused &&
            !pendingPause;

          if (!active) {
            stop();
          } else if (frame === undefined) {
            written = viewport.scrollLeft;
            position = Math.min(maximum, Math.max(0, written));
            frame = view.requestAnimationFrame(advance);
          }
        };

        const reportAvailability = () => {
          const overflow = maximum > 0;
          const reducedMotion = preference.matches;

          if (
            lastAvailability?.overflow === overflow &&
            lastAvailability.reducedMotion === reducedMotion
          )
            return;

          lastAvailability = { overflow, reducedMotion };
          Queue.offerUnsafe(queue, Message.ChangedAvailability(lastAvailability));
        };

        const measure = () => {
          if (disposed) return;

          const { clientWidth, scrollWidth } = viewport;
          const { overflowX } = view.getComputedStyle(viewport);
          const scrollable = overflowX === "auto" || overflowX === "scroll";
          const next = scrollable && clientWidth > 0 ? Math.max(0, scrollWidth - clientWidth) : 0;

          if (next !== maximum) stop();
          maximum = next;
          reportAvailability();
          syncPlayback();
        };

        const pauseForInput = () => {
          if (args.paused || pendingPause) return;

          pendingPause = true;
          stop();
          Queue.offerUnsafe(queue, Message.InteractedWithViewport());
        };

        const changedPreference = () => {
          syncPlayback();
          reportAvailability();
        };

        const sizes = new ResizeObserver(measure);

        const visibility = new IntersectionObserver((entries) => {
          intersecting = entries.at(-1)?.isIntersecting === true;
          syncPlayback();
        });

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            disposed = true;
            stop();
            listeners.abort();
            sizes.disconnect();
            visibility.disconnect();
          }),
        );

        viewport.addEventListener("focusin", pauseForInput, { signal, capture: true });
        viewport.addEventListener("keydown", pauseForInput, { signal, capture: true });
        viewport.addEventListener("pointerdown", pauseForInput, { signal, capture: true });
        viewport.addEventListener(
          "wheel",
          ({ deltaX, deltaY, shiftKey }) => {
            if (shiftKey || Math.abs(deltaX) > Math.abs(deltaY)) pauseForInput();
          },
          { signal, capture: true, passive: true },
        );
        viewport.addEventListener(
          "scroll",
          () => {
            if (frame !== undefined && Math.abs(viewport.scrollLeft - written) > 1) pauseForInput();
          },
          { signal, passive: true },
        );
        document.addEventListener("visibilitychange", syncPlayback, { signal });
        preference.addEventListener("change", changedPreference, { signal });
        sizes.observe(viewport);
        sizes.observe(content);
        visibility.observe(viewport);

        if (viewport.contains(document.activeElement)) pauseForInput();
        measure();

        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            args = next;

            if (next.paused) pendingPause = false;
            syncPlayback();
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

/** Headless marquee for automatically reading a single, horizontally overflowing strip. */
export const MarqueeNoDeps = Html.component({
  name: "Marquee",
  props: MarqueeProps,
  model: Schema.Struct({
    paused: Schema.Boolean,
    overflow: Schema.NullOr(Schema.Boolean),
    reducedMotion: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({ paused: false, overflow: null, reducedMotion: false }),
  update: {
    ChangedAvailability: ($, { overflow, reducedMotion }) => $.evolve({ overflow, reducedMotion }),
    InteractedWithViewport: ($) => $.evolve({ paused: true }),
    ClickedToggle: ($) =>
      $.model.overflow && !$.model.reducedMotion ? $.evolve({ paused: !$.model.paused }) : $.model,
  },
  parts: (p, { paused, overflow, reducedMotion }) => {
    const viewportId = p.id("viewport");
    const toggleLabel = paused ? p.props.resumeLabel : p.props.pauseLabel;

    return {
      root: p.part(["div", "section"], (b) =>
        b.attrs({ "data-marquee-root": "", "data-part": "root" }),
      ),
      viewport: p.part(["div", "section"], (b) =>
        b.attrs({
          "data-marquee-viewport": "",
          "data-part": "viewport",
          role: "region",
          "aria-label": p.props.label,
          id: viewportId,
          dir: "ltr",
          tabindex: overflow === false ? undefined : "0",
        }),
      ),
      content: p.part(["div", "ul", "ol"], (b) =>
        b
          .attr("data-part", "content")
          .onMount(TrackMarquee({ paused, speed: p.props.speed ?? 32 })),
      ),
      toggle: p.part("button", (b) =>
        b
          .attrs({
            "data-part": "toggle",
            type: "button",
            "aria-controls": viewportId,
            "aria-disabled": overflow !== true || reducedMotion ? "true" : undefined,
            "aria-label": toggleLabel,
          })
          .on("click", Message.ClickedToggle()),
      ),
      toggleLabel,
    };
  },
});

/** Marquee with no application Layers required. */
export const Marquee = MarqueeNoDeps;
