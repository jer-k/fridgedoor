import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";
import { NumberFieldFormat } from "effect/ui/kit";

/** A controlled number, Intl formatting options and optional animation and announcement settings. */
export const TickerProps = Schema.Struct({
  value: Schema.Finite,
  locale: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  format: Schema.optional(
    Schema.Struct({
      ...NumberFieldFormat.fields,
      roundingIncrement: Schema.optional(
        Schema.Literals([1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000]),
      ),
    }),
  ),
  durationMs: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  easing: Schema.optional(Schema.Literals(["linear", "ease-out"])),
  direction: Schema.optional(Schema.Literals(["both", "up", "down"])),
  announce: Schema.optional(Schema.Boolean),
});

/** The consumer-controlled inputs to Ticker. */
export type TickerProps = typeof TickerProps.Type;

const { announce: _, ...motionFields } = TickerProps.fields;

const TickerMotion = Schema.Struct({ ...motionFields, targetText: Schema.String });

type TickerMotion = typeof TickerMotion.Type;

function formatterFor({ locale, format }: Pick<TickerProps, "locale" | "format">) {
  let locales: string[] | undefined;

  try {
    locales = Intl.getCanonicalLocales(locale);
  } catch {
    locales = undefined;
  }

  try {
    return new Intl.NumberFormat(locales, format);
  } catch {
    return new Intl.NumberFormat(locales);
  }
}

/** Updates the existing text node in place so the renderer can still patch it on a prop change. */
function trackValue(node: HTMLElement, initial: TickerMotion) {
  const view = node.ownerDocument.defaultView;
  const text = node.firstChild;

  if (view === null || text === null) return;

  const motion = view.matchMedia?.("(prefers-reduced-motion: reduce)");
  let current = initial;
  let shown = initial.value;
  let formatter = formatterFor(initial);
  let frame: number | undefined;

  const write = (formatted: string) => {
    if (text.nodeValue !== formatted) text.nodeValue = formatted;
  };

  const stop = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    frame = undefined;
    node.removeAttribute("data-direction");
  };

  const finish = () => {
    stop();
    shown = current.value;
    write(current.targetText);
  };

  const onMotionChange = () => {
    if (motion?.matches) finish();
  };

  motion?.addEventListener("change", onMotionChange);

  return {
    update: (next: TickerMotion) => {
      const valueChanged = !Object.is(next.value, current.value);
      current = next;
      formatter = formatterFor(next);
      const duration = next.durationMs ?? 450;
      const direction = next.value > shown ? "up" : "down";

      if (
        duration === 0 ||
        motion?.matches ||
        shown === next.value ||
        (next.direction !== undefined && next.direction !== "both" && next.direction !== direction)
      ) {
        finish();

        return;
      }

      write(formatter.format(shown));

      if (!valueChanged) return;

      stop();
      node.setAttribute("data-direction", direction);
      const from = shown;
      const to = next.value;
      const started = view.performance.now();

      const step = (time: number) => {
        if (time >= started + duration) {
          finish();

          return;
        }

        const fraction = Math.max(0, (time - started) / duration);
        const progress = next.easing === "linear" ? fraction : 1 - (1 - fraction) ** 3;
        const value = from * (1 - progress) + to * progress;
        const bounded = Math.min(Math.max(from, to), Math.max(Math.min(from, to), value));
        shown =
          current.format === undefined && Number.isInteger(from) && Number.isInteger(to)
            ? Math.round(bounded) + 0
            : bounded;
        write(formatter.format(shown));
        frame = view.requestAnimationFrame(step);
      };

      frame = view.requestAnimationFrame(step);
    },
    dispose: () => {
      stop();
      motion?.removeEventListener("change", onMotionChange);
    },
  };
}

const TrackTickerValue = Mount.make(
  "TrackTickerValue",
  { args: TickerMotion },
  Effect.fnUntraced(function* (
    node: HTMLElement,
    initial: TickerMotion,
    changes: Stream.Stream<TickerMotion>,
  ) {
    const tracker = yield* Effect.acquireRelease(
      Effect.sync(() => trackValue(node, initial)),
      (tracker) => Effect.sync(() => tracker?.dispose()),
    );

    if (tracker !== undefined) {
      yield* Stream.runForEach(changes, (next) => Effect.sync(() => tracker.update(next)));
    }

    return Component.noop;
  }),
);

/** Headless numeric readout. The target is always available to assistive technology. */
export const TickerNoDeps = Html.component({
  name: "Ticker",
  props: TickerProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => {
    const { announce, ...motion } = p.props;
    const text = formatterFor(motion).format(motion.value);

    return {
      text,
      root: p.part(["div", "span", "p"], (b) =>
        b.attrs({ "data-part": "root", "data-ticker-root": "" }),
      ),
      value: p.part("span", (b) =>
        b.attr("data-part", "value").children(
          new Html.Element<never, never, Html.EventsOf<"bdi">, HTMLElement>("bdi")
            .attrs({ "data-part": "display", "aria-hidden": "true" })
            .onMount(TrackTickerValue({ ...motion, targetText: text }))
            .children(text),
          new Html.Element<never>("bdi")
            .attrs({
              "data-part": "target",
              "aria-live": announce ? "polite" : undefined,
              "aria-atomic": announce ? "true" : undefined,
            })
            .style({
              position: "absolute",
              inlineSize: "1px",
              blockSize: "1px",
              overflow: "hidden",
              clipPath: "inset(50%)",
              whiteSpace: "nowrap",
              userSelect: "none",
            })
            .children(text),
        ),
      ),
    };
  },
});

/** Ticker with no application Layers required. */
export const Ticker = TickerNoDeps;
