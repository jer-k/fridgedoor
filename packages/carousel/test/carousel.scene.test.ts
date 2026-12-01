import { Html } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Locator } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { photoProps } from "./carousel.cases.ts";
import { CarouselNoDeps } from "../src/carousel.ts";
import { TrackCarousel } from "../src/track-carousel.ts";

const part = (name: string) => Locator.attr("data-part", name);

it.effect("renders measured slide and indicator semantics through headless parts", () =>
  Effect.gen(function* () {
    const props = { ...photoProps, playing: true, playLabel: "Play", pauseLabel: "Pause" };

    const s = yield* HtmlScene.make(CarouselNoDeps, props, {
      elements: Html.vocabulary,
      view: (carousel, h) =>
        carousel
          .root(h.section)
          .children(
            carousel.rotation(h.button),
            carousel
              .viewport(h.div)
              .children(
                carousel
                  .track(h.div)
                  .children(
                    carousel.slides.map(({ id, slide, panel }) =>
                      slide(h.div.key(id))
                        .attr("aria-label", id)
                        .children(panel(h.div).children(id)),
                    ),
                  ),
              ),
            carousel
              .indicators(h.div)
              .children(
                carousel.tabs.map(({ id, indicator }) => indicator(h.button.key(id)).children(id)),
              ),
            carousel.announcer(h.p).children("Dunes"),
          ),
    });

    s.expectMount(
      TrackCarousel({
        props,
        direction: "ltr",
        revision: 0,
        rotationBlocked: false,
        rotationHeld: null,
        intent: null,
      }),
    );
    s.expect(Locator.attr("aria-live", "off")).toHaveCount(1);
    s.expect(Locator.attr("aria-atomic", "true")).toHaveCount(1);
    s.expect(part("track")).toHaveAttributes({ "aria-live": false, "aria-atomic": false });
    s.expect(part("announcer")).toHaveAttributes({ role: "status", "aria-live": "off" });
    s.expect(part("root")).toHaveAttributes({ "data-playing": "", "data-rotation-cycle": false });
    s.expect(part("rotation")).toHaveAttributes({ "aria-label": "Pause", type: "button" });
    s.expect(Locator.attr("aria-label", "Dunes")).toHaveAttributes({
      "data-selected": "",
      "data-in-view": "",
      inert: false,
      role: "group",
    });
    s.expect(Locator.attr("aria-label", "Glacier")).toHaveAttributes({
      "data-near": "",
      "aria-hidden": "true",
      inert: "",
    });
    s.expect(Locator.attr("role", "tabpanel")).toHaveCount(6);
    s.expect(Locator.inside(Locator.attr("data-selected"), part("panel"))).toHaveAttribute(
      "tabindex",
      "0",
    );
    s.expect(Locator.attr("data-carousel-index", "0")).toHaveAttributes({
      "aria-selected": "true",
      role: "tab",
      tabindex: "0",
    });
    s.expect(Locator.attr("data-carousel-index", "1")).toHaveAttributes({
      "aria-selected": "false",
      tabindex: "-1",
    });
  }),
);

it.effect("passes free-drag options to the measured viewport", () =>
  Effect.gen(function* () {
    const props = { ...photoProps, dragFree: true };

    const s = yield* HtmlScene.make(CarouselNoDeps, props, {
      elements: Html.vocabulary,
      view: (carousel, h) => carousel.root(h.div).children(carousel.viewport(h.div)),
    });

    s.expectMount(
      TrackCarousel({
        props,
        direction: "ltr",
        revision: 0,
        rotationBlocked: false,
        rotationHeld: null,
        intent: null,
      }),
    );
  }),
);

it.effect("enables auto height only for horizontal slide viewports", () =>
  Effect.gen(function* () {
    const props = { ...photoProps, autoHeight: true };

    const s = yield* HtmlScene.make(CarouselNoDeps, props, {
      elements: Html.vocabulary,
      view: (carousel, h) => carousel.root(h.div).children(carousel.viewport(h.div)),
    });

    s.expectMount(
      TrackCarousel({
        props,
        direction: "ltr",
        revision: 0,
        rotationBlocked: false,
        rotationHeld: null,
        intent: null,
      }),
    );
    s.expect(part("viewport")).toHaveAttribute("data-auto-height", "");
  }),
);
