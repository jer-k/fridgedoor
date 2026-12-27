// @vitest-environment happy-dom
import { MessageLog, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { afterEach, describe, expect, it } from "@effect/vitest";
import { Effect, Predicate, Schema } from "effect";
import { conform, init } from "everystate";
import type { Observation } from "everystate";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { CarouselNoDeps, CarouselProps } from "../src/carousel.ts";
import { RotationHold } from "../src/carousel-state.ts";
import { rotationSpec } from "./carousel-rotation-spec.ts";
import { rotationTrace } from "./carousel-rotation-trace.ts";
import type { RotationTraceEntry } from "./carousel-rotation-trace.ts";
import { photoProps } from "./carousel.cases.ts";

const ChangedIndex = UiSchema.TaggedEnum({ ChangedIndex: { index: Schema.Int } });

const ConsumerProps = Schema.Struct({
  ...CarouselProps.fields,
  hideViewport: Schema.optional(Schema.Boolean),
});

type ConsumerProps = typeof ConsumerProps.Type;

const RefusingConsumer = Html.component({
  name: "RefusingConsumer",
  props: ConsumerProps,
  model: Schema.Struct({ index: Schema.Int }),
  message: ChangedIndex,
}).make({
  init: ({ props }) => ({ index: props.index }),
  update: { ChangedIndex: ($, { index }) => $.evolve({ index }) },
  view: (h, { index }) => {
    const { hideViewport, ...props } = h.props;

    return CarouselNoDeps(h, {
      key: "rotation",
      props: { ...props, index },
      onEmit: {
        RequestedIndex: ({ index }) => ChangedIndex.ChangedIndex({ index }),
        RequestedRotation: () => undefined,
      },
      view: (carousel) =>
        carousel
          .root(h.section)
          .children(
            carousel.rotation(h.button),
            carousel.previous(h.button),
            carousel.next(h.button),
            carousel.announcer(h.p),
            hideViewport === true
              ? undefined
              : carousel
                  .viewport(h.div)
                  .children(
                    carousel
                      .track(h.div)
                      .children(
                        carousel.slides.map(({ id, slide }) => slide(h.div.key(id)).children(id)),
                      ),
                  ),
          ),
    });
  },
});

const interval = 1000;

const fade = 260;

const query = "(prefers-reduced-motion: reduce)";

const settle = Effect.promise(async () => {
  await vi.advanceTimersByTimeAsync(0);
  await setImmediate();
});

const advance = (ms: number) =>
  Effect.promise(() => vi.advanceTimersByTimeAsync(ms)).pipe(Effect.andThen(settle));

/**
 * Mount a fade Carousel under a consumer that accepts index requests and
 * refuses every rotation request. It runs on `BrowserHost` in happy-dom
 * because `TestHost` never runs the viewport mount that owns the timer.
 */
const mountRotation = Effect.fnUntraced(function* (count = 2) {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
  });

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 320, 180),
  );

  const media = window.matchMedia(query);
  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  const container = document.createElement("main");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));
  const frames: RotationTraceEntry[] = [];

  const log = yield* MessageLog.makeEncoded((batch) =>
    Effect.sync(() => {
      frames.push(...batch);
    }),
  );

  let props: ConsumerProps = {
    ...photoProps,
    slides: photoProps.slides.slice(0, count),
    transition: "fade",
    playing: true,
    interval,
    playLabel: "Play",
    pauseLabel: "Pause",
  };

  const root = yield* BrowserHost.mountEffect(RefusingConsumer, props, container, {
    head: false,
  }).pipe(Effect.provideService(MessageLog.MessageLog, log));

  yield* settle;

  const element = (part: string) => {
    const node = container.querySelector<HTMLElement>(`[data-part="${part}"]`);

    if (node === null) throw new Error(`Missing carousel part: ${part}`);

    return node;
  };

  const record = (environment: Observation) =>
    settle.pipe(Effect.andThen(Effect.sync(() => frames.push({ environment }))));

  const click = (part: string) =>
    Effect.sync(() => element(part).click()).pipe(Effect.andThen(settle));

  const setProps = (changes: Partial<ConsumerProps>) =>
    Effect.sync(() => {
      props = { ...props, ...changes };
      root.setProps(props);
    }).pipe(Effect.andThen(settle));

  const setReduced = (value: boolean) =>
    record({ action: "SetReduced", params: [value] }).pipe(
      Effect.andThen(
        Effect.sync(() => {
          Object.defineProperty(media, "matches", { configurable: true, value });
          media.dispatchEvent(new Event("change"));
        }),
      ),
      Effect.andThen(settle),
    );

  const hover = (value: boolean) =>
    record({ action: "SetTemporary", params: ["hover", value] }).pipe(
      Effect.andThen(
        Effect.sync(() => {
          const type = value ? "pointerenter" : "pointerleave";
          element("root").dispatchEvent(new PointerEvent(type, { pointerType: "mouse" }));
        }),
      ),
      Effect.andThen(settle),
    );

  const setHidden = (value: boolean) =>
    record({ action: "SetTemporary", params: ["hidden", value] }).pipe(
      Effect.andThen(
        Effect.sync(() => {
          vi.spyOn(document, "hidden", "get").mockReturnValue(value);
          document.dispatchEvent(new Event("visibilitychange"));
        }),
      ),
      Effect.andThen(settle),
    );

  const focus = record({ action: "FocusIn" }).pipe(
    Effect.andThen(
      Effect.sync(() => {
        const target = element("next");
        target.focus();
        expect(target.matches(":focus-visible")).toBe(true);
      }),
    ),
    Effect.andThen(settle),
  );

  const rotationRequests = () =>
    frames.flatMap((frame) =>
      "component" in frame && frame.component === "Carousel" && "events" in frame
        ? frame.events.filter(Predicate.isTagged("RequestedRotation"))
        : [],
    );

  const held = () => element("root").getAttribute("data-rotation-held");

  const cycle = () => element("root").getAttribute("data-rotation-cycle");

  return {
    frames,
    rotationRequests,
    held,
    cycle,
    element,
    click,
    setProps,
    setReduced,
    setHidden,
    hover,
    focus,
    index: () => root.model()?.index,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("NoAdvanceAfterUserStop", () => {
  it.effect("a refused pause keeps the timer from advancing until the user plays", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.click("rotation");
      yield* advance(interval);
      expect(play.index()).toBe(0);
      expect(play.element("rotation").getAttribute("aria-label")).toBe("Play");

      yield* play.click("rotation");
      yield* advance(interval);
      expect(play.index()).toBe(1);
    }),
  );

  it.effect("an accepted pause survives the consumer setting playing back to true", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.click("rotation");
      yield* play.setProps({ playing: false });
      yield* play.setProps({ playing: true });
      yield* advance(interval);
      expect(play.index()).toBe(0);
    }),
  );

  it.effect("keyboard focus latches even while the consumer has stopped rotation", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.setProps({ playing: false });
      yield* play.focus;
      yield* play.setProps({ playing: true });
      yield* advance(interval);
      expect(play.index()).toBe(0);
      expect(play.element("rotation").getAttribute("aria-label")).toBe("Play");
    }),
  );

  it.effect("Pause during an end hold stays stopped after moving back, until Play", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.click("next");
      expect(play.held()).toBe("end");
      expect(play.element("rotation").getAttribute("aria-label")).toBe("Pause");

      yield* play.click("rotation");
      expect(play.held()).toBeNull();
      yield* play.click("previous");
      yield* advance(fade + interval);
      expect(play.index()).toBe(0);
      expect(play.element("rotation").getAttribute("aria-label")).toBe("Play");

      yield* play.click("rotation");
      yield* advance(interval);
      expect(play.index()).toBe(1);
    }),
  );
});

describe("EventuallyAdvances", () => {
  it.effect("the end stop clears when the index moves back or a stop is added", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.click("next");
      yield* advance(interval);
      expect(play.index()).toBe(1);
      expect(play.held()).toBe("end");
      expect(play.element("announcer").getAttribute("aria-live")).toBe("polite");
      expect(play.rotationRequests()).toEqual([]);

      yield* play.click("previous");
      expect(play.held()).toBeNull();
      yield* advance(fade + interval);
      expect(play.index()).toBe(1);

      yield* play.setProps({ slides: photoProps.slides.slice(0, 3) });
      yield* advance(fade + interval);
      expect(play.index()).toBe(2);
    }),
  );

  it.effect("hovering without pauseOnHover never postpones the next advance", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.setProps({ pauseOnHover: false });
      yield* advance(32);
      const cycle = play.cycle();
      expect(cycle).toMatch(/^[ab]$/);
      yield* play.hover(true);
      yield* advance(interval * 0.6);
      expect(play.cycle()).toBe(cycle);
      yield* play.hover(false);
      yield* advance(interval * 0.6);
      expect(play.index()).toBe(1);
    }),
  );

  it.effect("a viewport remounted after its hold cleared reports the cleared hold", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.setReduced(true);
      expect(play.held()).toBe("reduced-motion");

      yield* play.setProps({ hideViewport: true });
      yield* play.setReduced(false);
      yield* play.setProps({ hideViewport: false });
      expect(play.held()).toBeNull();
      expect(play.element("announcer").getAttribute("aria-live")).toBe("off");
      yield* advance(interval);
      expect(play.index()).toBe(1);
    }),
  );

  it.effect("reduced motion never advances and clears when the preference turns off", () =>
    Effect.gen(function* () {
      const play = yield* mountRotation();
      yield* play.setReduced(true);
      yield* advance(interval);
      expect(play.index()).toBe(0);
      expect(play.held()).toBe("reduced-motion");
      expect(play.element("announcer").getAttribute("aria-live")).toBe("polite");
      expect(play.rotationRequests()).toEqual([]);

      yield* play.setReduced(false);
      yield* advance(interval);
      expect(play.index()).toBe(1);
    }),
  );
});

it.effect("publishes a fresh countdown after manual navigation and clears it on teardown", () =>
  Effect.gen(function* () {
    const play = yield* mountRotation(3);
    const root = play.element("root");
    const duration = () => root.style.getPropertyValue("--carousel-rotation-interval");
    yield* advance(32);
    const initial = play.cycle();
    expect(initial).toMatch(/^[ab]$/);
    expect(duration()).toBe("1000ms");

    yield* play.click("next");
    expect(play.cycle()).toBeNull();
    expect(duration()).toBe("");
    yield* advance(fade + 32);
    expect(play.index()).toBe(1);
    expect(play.cycle()).toMatch(/^[ab]$/);
    expect(play.cycle()).not.toBe(initial);

    const navigated = play.cycle();
    yield* play.setProps({ interval: 1200 });
    yield* play.setProps({ interval: 1500 });
    yield* advance(32);
    expect(play.cycle()).toBe(navigated === "a" ? "b" : "a");
    expect(duration()).toBe("1500ms");

    yield* play.setProps({ playing: false });
    expect(play.cycle()).toBeNull();
    yield* play.setProps({ playing: true });
    yield* advance(32);
    expect(duration()).toBe("1500ms");
    yield* play.setProps({ hideViewport: true });
    yield* advance(1500);
    expect(play.cycle()).toBeNull();
    expect(duration()).toBe("");
    expect(play.index()).toBe(1);
  }),
);

it.effect("a refusing consumer's run through every rotation input conforms to the model", () =>
  Effect.gen(function* () {
    const play = yield* mountRotation(3);
    yield* advance(32);
    const first = play.cycle();
    expect(first).toMatch(/^[ab]$/);
    yield* advance(interval + fade);
    expect(play.cycle()).toMatch(/^[ab]$/);
    expect(play.cycle()).not.toBe(first);
    yield* play.hover(true);
    expect(play.cycle()).toBeNull();
    yield* advance(interval);
    yield* play.hover(false);
    yield* advance(32);
    expect(play.cycle()).toMatch(/^[ab]$/);
    yield* play.setHidden(true);
    expect(play.cycle()).toBeNull();
    yield* advance(interval);
    yield* play.setHidden(false);
    yield* advance(32);
    expect(play.cycle()).toMatch(/^[ab]$/);
    yield* play.focus;
    expect(play.cycle()).toBeNull();
    yield* advance(interval);
    yield* play.click("rotation");
    yield* play.click("rotation");
    yield* advance(interval);
    yield* play.click("rotation");
    yield* play.setReduced(true);
    expect(play.cycle()).toBeNull();
    yield* advance(interval);
    yield* play.setReduced(false);
    yield* advance(interval + fade);
    expect(play.held()).toBe("end");
    expect(play.cycle()).toBeNull();
    yield* play.click("rotation");
    yield* play.click("rotation");
    yield* play.click("previous");
    yield* advance(fade + interval + fade);
    yield* settle;

    expect(play.index()).toBe(2);

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const trace = rotationTrace(play.frames);
    const result = conform({ ...rotationSpec("Refuse"), trace });
    const lines = trace.split("\n");
    expect(result.status, JSON.stringify({ trace: lines, result }, null, 2)).toBe("conforms");
    expect(result.matched).toBe(lines.length);

    const decodeHold = Schema.decodeUnknownSync(
      Schema.Struct({ held: Schema.NullOr(RotationHold) }),
    );

    const isHoldUpdate = (frame: RotationTraceEntry) =>
      Predicate.isTagged(frame, "Update") &&
      Predicate.isTagged(frame.message, "ChangedRotationHold") &&
      decodeHold(frame.message).held !== null;

    const tampered = play.frames.findIndex(isHoldUpdate);
    expect(tampered).toBeGreaterThanOrEqual(0);

    const wrongHold = play.frames.map((frame, index) => {
      if (index !== tampered || !Predicate.isTagged(frame, "Update")) return frame;
      const model: unknown = frame.model;

      return Predicate.isObject(model)
        ? { ...frame, model: { ...model, rotationHeld: null } }
        : frame;
    });

    const wrong = conform({ ...rotationSpec("Refuse"), trace: rotationTrace(wrongHold) });
    expect(wrong.status).not.toBe("conforms");

    const grouped = play.frames.map((frame) =>
      Predicate.isTagged(frame, "Update") &&
      Predicate.isTagged(frame.message, "MeasuredSlides") &&
      Predicate.isObject(frame.message)
        ? { ...frame, message: { ...frame.message, stops: [0, 2], bySlide: [0, 0, 1] } }
        : frame,
    );

    expect(() => rotationTrace(grouped)).toThrow(/one stop per slide/);
  }),
);
