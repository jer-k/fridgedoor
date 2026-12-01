import { Story } from "@effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { galleryProps } from "./lightbox.cases.ts";
import {
  LightboxDef,
  LightboxEvents,
  LightboxMessage,
  lightboxBehavior,
} from "../src/lightbox-state.ts";

const StoryLightbox = LightboxDef.make({ ...lightboxBehavior, view: (h) => h.div });

it.effect(
  "accepts a trigger index and announces accepted navigation without announcing external changes",
  () =>
    Effect.gen(function* () {
      const s = yield* Story.make(StoryLightbox, galleryProps);
      s.send(LightboxMessage.PressedTrigger({ id: "Glacier" })).emitted(
        LightboxEvents.RequestedOpen({ index: 1 }),
      );
      expect(s.model.origin).toBe("Glacier");
      s.props({ ...galleryProps, open: true, index: 1 }).send(
        LightboxMessage.PresentedPhoto({ index: 1 }),
      );
      expect(s.model.announcement).toBeNull();

      s.send(LightboxMessage.Navigated({ index: 2, reason: "keyboard" }))
        .emitted(LightboxEvents.RequestedIndex({ index: 2, reason: "keyboard" }))
        .props({ ...galleryProps, open: true, index: 2 })
        .send(LightboxMessage.PresentedPhoto({ index: 2 }));
      expect(s.model.announcement).toBe(2);
      s.send(LightboxMessage.SettledZoom({ id: "Pines", scale: 2, limit: 3 }));
      expect(s.model.zoom?.scale).toBe(2);

      s.props({ ...galleryProps, open: true, index: 0 })
        .send(LightboxMessage.PresentedPhoto({ index: 0 }))
        .send(LightboxMessage.SettledZoom({ id: "Pines", scale: 2, limit: 3 }));
      expect(s.model.announcement).toBeNull();
      expect(s.model.zoom).toBeNull();
      s.send(LightboxMessage.SwipedDown()).emitted(
        LightboxEvents.RequestedClose({ reason: "swipe" }),
      );
      s.props(galleryProps).send(LightboxMessage.FinishedExitAnimation());
      expect(s.model.exitReady).toBe(true);
      s.send(LightboxMessage.ClosedDialog());
      expect(s.model.presented).toBeNull();
    }),
);
