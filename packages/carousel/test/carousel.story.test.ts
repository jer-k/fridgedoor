import { Story } from "@effect/ui/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { photoProps } from "./carousel.cases.ts";
import {
  CarouselDef,
  CarouselEvents,
  CarouselMessage,
  carouselBehavior,
  followsHeight,
} from "../src/carousel-state.ts";

const StoryCarousel = CarouselDef.make({ ...carouselBehavior, view: (h) => h.div });

describe("Carousel update", () => {
  it.effect("requests a measured group boundary and can be refused", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StoryCarousel, { ...photoProps, index: 1 });
      s.send(
        CarouselMessage.MeasuredSlides({
          ids: photoProps.slides.map(({ id }) => id),
          stops: [0, 3],
          bySlide: [0, 0, 0, 1, 1, 1],
          loop: false,
        }),
      )
        .send(CarouselMessage.PressedControl({ step: 1 }))
        .emitted(CarouselEvents.RequestedIndex({ index: 3, reason: "button" }));

      s.send(CarouselMessage.Navigated({ from: 1, index: null, step: 0, reason: "swipe" }));
      expect(s.model.revision).toBe(2);
      expect(s.model.intent).toBeNull();
    }),
  );

  it.effect("latches a focus stop even if the consumer refuses it, until the rotation button", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StoryCarousel, { ...photoProps, playing: true });
      s.send(CarouselMessage.FocusedWithin()).emitted(
        CarouselEvents.RequestedRotation({ playing: false, reason: "focus" }),
      );
      expect(s.model.rotationBlocked).toBe(true);

      s.send(CarouselMessage.PressedRotation()).emitted(
        CarouselEvents.RequestedRotation({ playing: true, reason: "button" }),
      );
      expect(s.model.rotationBlocked).toBe(false);
    }),
  );

  it.effect("records a system hold without asking the consumer to stop", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StoryCarousel, { ...photoProps, playing: true });
      s.send(CarouselMessage.ChangedRotationHold({ held: "end" }));
      expect(s.model.rotationHeld).toBe("end");
      expect(s.model.rotationBlocked).toBe(false);

      s.send(CarouselMessage.ChangedRotationHold({ held: null }));
      expect(s.model.rotationHeld).toBeNull();
    }),
  );
});

it.effect("requests an off-snap selection once a free glide rests, except in fade mode", () =>
  Effect.gen(function* () {
    const props = { ...photoProps, dragFree: true };
    const s = yield* Story.make(StoryCarousel, props);
    s.send(CarouselMessage.FinishedGlide({ from: 0, index: 0 }));
    expect(s.model.revision).toBe(0);
    s.send(CarouselMessage.FinishedGlide({ from: 0, index: 2 })).emitted(
      CarouselEvents.RequestedIndex({ index: 2, reason: "swipe" }),
    );
    expect(s.model.intent).toEqual({ from: 0, index: 2, step: 0, free: true });
    s.props({ ...props, transition: "fade" }).send(
      CarouselMessage.FinishedGlide({ from: 0, index: 1 }),
    );
    expect(s.model.revision).toBe(1);
  }),
);

it("keeps auto height scoped to horizontal slide mode", () => {
  expect(followsHeight({ ...photoProps, autoHeight: true })).toBe(true);
  expect(followsHeight({ ...photoProps, autoHeight: true, orientation: "vertical" })).toBe(false);
  expect(followsHeight({ ...photoProps, autoHeight: true, transition: "fade" })).toBe(false);
  expect(followsHeight(photoProps)).toBe(false);
});
