import { DirectionProvider } from "@effect/ui-kit";
import { Story } from "@effect/ui/testing";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { dayProps } from "./pager.cases.ts";
import { PagerDef, PagerEvents, PagerMessage, pagerBehavior } from "../src/pager-state.ts";

const PagerStory = PagerDef.make({ ...pagerBehavior, view: (h) => h.div });

describe("Pager update", () => {
  it.effect("clears a refused swipe without announcing a change", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PagerStory, dayProps);
      s.send(PagerMessage.ChangedMotion({ motion: "swiping" }))
        .send(
          PagerMessage.ReleasedGesture({
            index: 0,
            displacement: -0.4,
            velocity: 0,
            reason: "swipe",
          }),
        )
        .emitted(PagerEvents.RequestedPage({ index: 1, reason: "swipe" }));
      expect(s.model.requested).toBe(1);

      s.send(PagerMessage.ChangedMotion({ motion: "settling" })).send(
        PagerMessage.PresentedPage({ index: 0, previousIndex: 0, revision: 1 }),
      );
      expect(s.model).toMatchObject({ motion: "settling", requested: null, announced: null });
      s.send(PagerMessage.ChangedMotion({ motion: "idle" }));
      expect(s.model.motion).toBe("idle");

      s.props({ ...dayProps, index: 1 }).send(
        PagerMessage.PresentedPage({ index: 1, previousIndex: 0, revision: 1 }),
      );
      expect(s.model.announced).toBeNull();
    }),
  );

  it.effect("suppresses out-of-range requests and recognizes a programmatic jump", () =>
    Effect.gen(function* () {
      const props = { ...dayProps, min: 0, max: 4 };
      const s = yield* Story.make(PagerStory, props);
      s.send(PagerMessage.PressedControl({ step: -1, reason: "button" })).send(
        PagerMessage.ReleasedGesture({ index: 0, displacement: 0.5, velocity: 2, reason: "swipe" }),
      );
      expect(s.model.requested).toBeNull();
      s.props({ ...props, index: 4 })
        .send(PagerMessage.PresentedPage({ index: 4, previousIndex: 0, revision: 1 }))
        .send(PagerMessage.PressedControl({ step: 1, reason: "keyboard" }));
      expect(s.model).toMatchObject({ jumped: true, motion: "idle", announced: null });
    }),
  );

  it.effect("requests and announces an accepted RTL swipe using the inherited direction", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PagerStory, { ...dayProps, index: -2 });
      s.shared(DirectionProvider, { direction: "rtl" })
        .send(
          PagerMessage.ReleasedGesture({
            index: -2,
            displacement: 0.3,
            velocity: 0,
            reason: "swipe",
          }),
        )
        .emitted(PagerEvents.RequestedPage({ index: -1, reason: "swipe" }))
        .props({ ...dayProps, index: -1 })
        .send(PagerMessage.PresentedPage({ index: -1, previousIndex: -2, revision: 1 }));
      expect(s.model).toMatchObject({ jumped: false, announced: -1, requested: null });
    }),
  );
});
