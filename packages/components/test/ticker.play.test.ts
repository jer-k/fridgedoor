// @vitest-environment happy-dom
import { setImmediate } from "node:timers/promises";
import { afterEach, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { BrowserHost, Html, HtmlServer } from "effect/ui/html";
import { vi } from "vitest";
import { Ticker, TickerProps } from "../src/ticker.ts";

const HostProps = Schema.Struct({ ...TickerProps.fields, hidden: Schema.optional(Schema.Boolean) });

type HostProps = typeof HostProps.Type;

const TickerHost = Html.component({
  name: "TickerHost",
  props: HostProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { hidden, ...props } = h.props;

    return h.div.children(
      hidden
        ? undefined
        : Ticker(h, {
            props,
            view: (ticker) => ticker.root(h.p).children(ticker.value(h.span)),
          }),
    );
  },
});

const motionQuery = "(prefers-reduced-motion: reduce)";

const mountTicker = Effect.fnUntraced(function* (initial: TickerProps, reducedMotion = false) {
  let now = 0;
  let id = 0;
  let props: HostProps = initial;
  const frames = new Map<number, FrameRequestCallback>();
  const media = window.matchMedia(motionQuery);
  const preference = vi.spyOn(media, "matches", "get").mockReturnValue(reducedMotion);

  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  const removeListener = vi.spyOn(media, "removeEventListener");
  vi.spyOn(window.performance, "now").mockImplementation(() => now);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    id += 1;
    frames.set(id, callback);

    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => frames.delete(id));

  const container = document.createElement("main");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));
  const root = yield* BrowserHost.mountEffect(TickerHost, props, container, { head: false });
  yield* Effect.promise(setImmediate);

  const part = (name: string) => {
    const node = container.querySelector(`[data-part="${name}"]`);

    if (node === null) throw new Error(`Missing ticker part: ${name}`);

    return node;
  };

  return {
    display: part("display"),
    target: part("target"),
    pendingFrames: () => frames.size,
    removeListener,
    advance: (ms: number) => {
      now += ms;
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((paint) => paint(now));
    },
    setReducedMotion: (reduced: boolean) => {
      preference.mockReturnValue(reduced);
      media.dispatchEvent(new Event("change"));
    },
    set: (updates: Partial<HostProps>) =>
      Effect.promise(async () => {
        props = { ...props, ...updates };
        root.setProps(props);
        await setImmediate();
      }),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

it.effect("renders the localized target in static HTML and exposes one live region", () =>
  Effect.gen(function* () {
    const { html } = yield* HtmlServer.renderToHtml(TickerHost, {
      value: -1234.5,
      locale: ["de-DE", "en-US"],
      format: { style: "currency", currency: "EUR" },
      announce: true,
    });

    const host = document.createElement("div");
    host.innerHTML = html;
    const display = host.querySelector('[data-part="display"]');
    const target = host.querySelector('[data-part="target"]');

    expect(display?.textContent).toBe("-1.234,50 €");
    expect(display?.getAttribute("aria-hidden")).toBe("true");
    expect(target?.textContent).toBe(display?.textContent);
    expect(target?.hasAttribute("aria-hidden")).toBe(false);
    expect(target?.getAttribute("aria-atomic")).toBe("true");
    expect([...host.querySelectorAll('[aria-live="polite"]')]).toEqual([target]);
  }),
);

it.effect("animates from the last paint and keeps intermediate text silent", () =>
  Effect.gen(function* () {
    const ticker = yield* mountTicker({
      value: 100,
      locale: "en-US",
      durationMs: 400,
      easing: "linear",
      announce: true,
    });

    expect(ticker.display.textContent).toBe("100");
    expect(ticker.pendingFrames()).toBe(0);

    yield* ticker.set({ value: 200 });
    expect(ticker.target.textContent).toBe("200");
    expect(ticker.display.textContent).toBe("100");
    expect(ticker.display.getAttribute("data-direction")).toBe("up");

    ticker.advance(33);
    expect(ticker.display.textContent).toBe("108");
    ticker.advance(67);
    expect(ticker.display.textContent).toBe("125");
    expect(ticker.target.textContent).toBe("200");

    yield* ticker.set({ value: -75 });
    expect(ticker.display.textContent).toBe("125");
    expect(ticker.display.getAttribute("data-direction")).toBe("down");
    expect(ticker.pendingFrames()).toBe(1);

    ticker.advance(100);
    expect(ticker.display.textContent).toBe("75");
    expect(ticker.target.textContent).toBe("-75");

    yield* ticker.set({ format: { minimumFractionDigits: 1, maximumFractionDigits: 1 } });
    expect(ticker.display.textContent).toBe("75.0");
    ticker.advance(300);
    expect(ticker.display.textContent).toBe("-75.0");
    expect(ticker.target.textContent).toBe("-75.0");
    expect(ticker.display.hasAttribute("data-direction")).toBe(false);
    expect(ticker.pendingFrames()).toBe(0);
  }),
);

it.effect("honors direction, reduced motion and zero duration, and cleans up on removal", () =>
  Effect.gen(function* () {
    const ticker = yield* mountTicker({ value: 10, direction: "up", durationMs: 400 }, true);
    expect(ticker.target.hasAttribute("aria-live")).toBe(false);
    yield* ticker.set({ value: 20 });
    expect(ticker.display.textContent).toBe("20");
    expect(ticker.pendingFrames()).toBe(0);

    ticker.setReducedMotion(false);
    yield* ticker.set({ value: 0 });
    expect(ticker.display.textContent).toBe("0");
    expect(ticker.pendingFrames()).toBe(0);
    yield* ticker.set({ value: 80 });
    ticker.advance(200);
    expect(ticker.display.textContent).toBe("70");
    ticker.setReducedMotion(true);
    expect(ticker.display.textContent).toBe("80");
    expect(ticker.pendingFrames()).toBe(0);

    ticker.setReducedMotion(false);
    yield* ticker.set({ value: 90, durationMs: 0 });
    expect(ticker.display.textContent).toBe("90");
    expect(ticker.pendingFrames()).toBe(0);
    yield* ticker.set({ value: 100, durationMs: 400 });
    expect(ticker.pendingFrames()).toBe(1);
    yield* ticker.set({ hidden: true });
    expect(ticker.pendingFrames()).toBe(0);
    expect(ticker.removeListener).toHaveBeenCalledWith("change", expect.any(Function));
  }),
);

it.effect("falls back independently for malformed locales and invalid number options", () =>
  Effect.gen(function* () {
    const ticker = yield* mountTicker({
      value: 12.5,
      locale: "en_US",
      format: { style: "currency", currency: "EUR" },
    });

    expect(ticker.display.textContent).toBe(
      new Intl.NumberFormat(undefined, { style: "currency", currency: "EUR" }).format(12.5),
    );
    yield* ticker.set({ locale: "de-DE", format: { style: "currency" } });
    expect(ticker.display.textContent).toBe("12,5");
    expect(ticker.target.textContent).toBe("12,5");
  }),
);
