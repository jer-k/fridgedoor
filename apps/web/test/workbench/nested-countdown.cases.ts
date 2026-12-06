import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Carousel } from "@fridgedoor/components/carousel";
import { Schema } from "effect";
import { Look } from "./photo-fixtures.ts";

const fixture = {
  slides: [{ id: "one" }, { id: "two" }],
  index: 0,
  roleDescription: "carousel",
  slideRoleDescription: "slide",
};

const NestedCountdown = Html.component({
  name: "NestedCountdown",
  props: Schema.Struct({ look: Look }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Carousel(h, {
      props: {
        ...fixture,
        label: "Outer carousel",
        indicatorsLabel: "Outer slides",
        transition: "fade",
        loop: true,
        playing: true,
        pauseOnHover: false,
        interval: 60_000,
      },
      view: (outer) =>
        outer
          .root(h.section)
          .attr("data-look", h.props.look)
          .children(
            outer.viewport(h.div).children(
              outer.track(h.div).children(
                outer.slides.map(({ id, index, slide, panel }) =>
                  slide(h.div.key(id)).children(
                    panel(h.div).children(
                      index === 0
                        ? Carousel(h, {
                            props: {
                              ...fixture,
                              label: "Inner carousel",
                              indicatorsLabel: "Inner slides",
                              playing: false,
                            },
                            view: (inner) =>
                              inner
                                .root(h.section)
                                .children(
                                  inner
                                    .viewport(h.div)
                                    .children(
                                      inner
                                        .track(h.div)
                                        .children(
                                          inner.slides.map(({ id, slide, panel }) =>
                                            slide(h.div.key(id)).children(
                                              panel(h.div).children(id),
                                            ),
                                          ),
                                        ),
                                    ),
                                  inner
                                    .indicators(h.div)
                                    .children(
                                      inner.tabs.map(({ id, indicator }) =>
                                        indicator(h.button.key(id))
                                          .attr("aria-label", id)
                                          .children(h.span.attr("data-part", "dot")),
                                      ),
                                    ),
                                ),
                          })
                        : id,
                    ),
                  ),
                ),
              ),
            ),
            outer
              .indicators(h.div)
              .children(
                outer.tabs.map(({ id, indicator }) =>
                  indicator(h.button.key(id))
                    .attr("aria-label", id)
                    .children(h.span.attr("data-part", "dot")),
                ),
              ),
          ),
    }),
});

export const NestedCountdownCases = Case.make(NestedCountdown, {
  gallery: { props: { look: "gallery" } },
  ambient: { props: { look: "ambient" } },
  "fridge-door": { props: { look: "fridge-door" } },
});
