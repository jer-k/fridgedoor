import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Schema } from "effect";
import { Carousel, CarouselProps } from "../src/carousel.ts";
import { Pager } from "../src/pager.ts";

const names = ["Dunes", "Glacier", "Pines", "Headland", "Salt flats", "Canyon"];

const palettes = [
  ["#fcaa74", "#c95c45", "#83332f"],
  ["#cbe9ec", "#5da4c1", "#335f82"],
  ["#d2d9ab", "#73917b", "#294d43"],
  ["#f0d6aa", "#39839a", "#17525c"],
  ["#f3c8c8", "#b479ac", "#634c79"],
  ["#ffcba1", "#a4494a", "#532841"],
];

const controls = {
  minBlockSize: "44px",
  minInlineSize: "44px",
  padding: "8px 14px",
};

const ExampleProps = Schema.Struct({
  ...CarouselProps.fields,
  dots: Schema.optional(Schema.Boolean),
  swipeResponse: Schema.optional(Schema.Literals([1, 3, "refuse"])),
  layout: Schema.optional(
    Schema.Literals(["cards", "loop", "variable", "synced", "free-strip", "window"]),
  ),
});

const Message = UiSchema.TaggedEnum({
  RequestedSlide: { index: Schema.Int, deferred: Schema.Boolean },
  AdvancedSwipeResponse: {},
  RequestedPlayback: { playing: Schema.Boolean },
  RequestedStrip: { index: Schema.Int },
  RecenteredWindow: {},
  LoadedTallImage: {},
});

const CarouselExample = Html.component({
  name: "CarouselExample",
  props: ExampleProps,
  model: Schema.Struct({
    index: Schema.Int,
    stripIndex: Schema.Int,
    playing: Schema.Boolean,
    windowBefore: Schema.Int,
    loaded: Schema.Boolean,
    pendingSwipe: Schema.NullOr(Schema.Int),
    responseRenders: Schema.Int,
  }),
  message: Message,
}).make({
  init: ({ props }) => ({
    index: props.index,
    stripIndex: 0,
    playing: props.playing ?? false,
    windowBefore: 1,
    loaded: false,
    pendingSwipe: null,
    responseRenders: 0,
  }),
  update: {
    RequestedSlide: ($, { index, deferred }) =>
      deferred
        ? $.evolve({ pendingSwipe: index, responseRenders: 0 })
        : $.evolve({
            index,
            pendingSwipe: null,
            stripIndex: $.props.layout === "free-strip" ? index : $.model.stripIndex,
          }),
    AdvancedSwipeResponse: ($) => {
      const responseRenders = $.model.responseRenders + 1;

      return responseRenders === $.props.swipeResponse && $.model.pendingSwipe !== null
        ? $.evolve({ responseRenders, index: $.model.pendingSwipe, pendingSwipe: null })
        : $.evolve({ responseRenders });
    },
    LoadedTallImage: ($) => $.evolve({ loaded: true }),
    RecenteredWindow: ($) => $.evolve({ windowBefore: 1 - $.model.windowBefore }),
    RequestedStrip: ($, { index }) =>
      $.evolve({
        stripIndex: index,
        index: $.props.layout === "free-strip" ? index : $.model.index,
      }),
    RequestedPlayback: ($, { playing }) => $.evolve({ playing }),
  },
  view: (h, model) => {
    const { layout, swipeResponse, dots, ...props } = h.props;

    const start =
      layout === "window"
        ? Math.max(0, Math.min(model.index - model.windowBefore, props.slides.length - 3))
        : 0;

    const slides = layout === "window" ? props.slides.slice(start, start + 3) : props.slides;

    return h.div.children(
      Carousel(h, {
        key: "photos",
        props: { ...props, slides, index: model.index - start, playing: model.playing },
        onEmit: {
          RequestedIndex: ({ index, reason }) =>
            Message.RequestedSlide({
              index: start + index,
              deferred: reason === "swipe" && swipeResponse !== undefined,
            }),
          RequestedRotation: ({ playing }) => Message.RequestedPlayback({ playing }),
        },
        view: (carousel) =>
          carousel
            .root(h.section)
            .style({
              display: "grid",
              gap: "12px",
              margin: "12px",
              maxInlineSize: "940px",
              minInlineSize: "260px",
              inlineSize: layout === "cards" ? "min(85vw, 780px)" : "min(92vw, 940px)",
              containerType: "inline-size",
              containerName: "cards",
              resize: layout === "cards" ? "horizontal" : undefined,
              overflow: "hidden",
            })
            .children(
              h.div.style({ display: "flex", flexWrap: "wrap", gap: "8px" }).children(
                props.playLabel === undefined
                  ? undefined
                  : carousel
                      .rotation(h.button)
                      .style(controls)
                      .children(carousel.playing ? props.pauseLabel : props.playLabel),
                carousel.previous(h.button).style(controls).children("Previous photo"),
                carousel.next(h.button).style(controls).children("Next photo"),
                swipeResponse !== undefined
                  ? h.button
                      .style(controls)
                      .disabled(model.pendingSwipe === null)
                      .on("click", Message.AdvancedSwipeResponse())
                      .children("Advance swipe response " + model.responseRenders)
                  : undefined,
                props.autoHeight
                  ? h.button
                      .style(controls)
                      .on("click", Message.LoadedTallImage())
                      .children("Load taller photo")
                  : undefined,
                layout === "window"
                  ? h.button
                      .style(controls)
                      .attr("type", "button")
                      .on("click", Message.RecenteredWindow())
                      .children("Recenter photo window")
                  : undefined,
              ),
              props.indicatorsLabel === undefined
                ? undefined
                : carousel
                    .indicators(h.div)
                    .style({ display: "flex", flexWrap: "wrap", gap: "6px" })
                    .children(
                      carousel.tabs.map(({ indicator, id, index, selected }) =>
                        indicator(h.button.key(id))
                          .attr("aria-label", id)
                          .style({ ...controls, fontWeight: selected ? "bold" : "normal" })
                          .children(
                            dots
                              ? h.span.attrs({ "data-part": "dot", "aria-hidden": "true" })
                              : String(start + index + 1),
                          ),
                      ),
                    ),
              props.playLabel === undefined
                ? undefined
                : h.div
                    .attrs({ "aria-hidden": "true", "data-carousel-progress": "" })
                    .children(h.div),
              carousel
                .viewport(h.div)
                .attrs({ role: "group", "aria-label": "Photos", "data-carousel-example": layout })
                .style({
                  blockSize: props.autoHeight
                    ? undefined
                    : props.orientation === "vertical"
                      ? "min(55vh, 520px)"
                      : "min(37vh, 420px)",
                })
                .children(
                  carousel.track(h.div).children(
                    carousel.slides.map(({ id, index, slide, panel, near }) => {
                      const [sky, land, shade] = palettes[(start + index) % palettes.length]!;

                      const flexible = {
                        loop: "calc(100% / 3)",
                        variable: 34 + (index % 3) * 14 + "%",
                      };

                      const flexBasis =
                        layout === "loop" || layout === "variable" ? flexible[layout] : undefined;

                      return slide(h.div.key(id))
                        .attr("aria-label", id)
                        .style({ flexBasis })
                        .children(
                          panel(h.div)
                            .style({
                              blockSize: props.autoHeight ? 120 + index * 32 + "px" : "100%",
                              display: "grid",
                              alignContent: "end",
                              padding: "min(4vw, 32px)",
                              boxSizing: "border-box",
                              background: near
                                ? `radial-gradient(ellipse at 68% 25%, #fff9cf 0 5%, transparent 16%), linear-gradient(155deg, ${sky} 40%, ${land} 41% 64%, ${shade} 65%)`
                                : shade,
                              color: "white",
                            })
                            .children(
                              h.h2
                                .style({ margin: "0", fontSize: "clamp(1.2rem, 4cqi, 2.2rem)" })
                                .children(id),
                            ),
                          props.autoHeight && index === 1 && model.loaded
                            ? h.img
                                .attrs({
                                  alt: "Loaded glacier artwork",
                                  src:
                                    "data:image/svg+xml," +
                                    encodeURIComponent(
                                      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="96"><rect width="640" height="96" fill="#5da4c1"/></svg>',
                                    ),
                                })
                                .style({ display: "block" })
                            : undefined,
                        );
                    }),
                  ),
                ),
              carousel
                .announcer(h.p)
                .style({ margin: "0" })
                .children(slides[carousel.selectedIndex]?.id),
            ),
      }),
      layout !== "synced" && layout !== "free-strip"
        ? undefined
        : Carousel(h, {
            key: "thumbnails",
            props: {
              ...props,
              label: "Thumbnails",
              indicatorsLabel: undefined,
              index: model.stripIndex,
              slidesToScroll: "auto",
              dragFree: layout === "free-strip",
              mouse: true,
            },
            onEmit: {
              RequestedIndex: ({ index }) => Message.RequestedStrip({ index }),
              RequestedRotation: () => undefined,
            },
            view: (carousel) =>
              carousel
                .root(h.section)
                .style({
                  maxInlineSize: layout === "free-strip" ? "min(92vw, 560px)" : "min(92vw, 940px)",
                  margin: "12px",
                })
                .children(
                  carousel
                    .viewport(h.div)
                    .style({ blockSize: "100px" })
                    .children(
                      carousel.track(h.div).children(
                        carousel.slides.map(({ id, index, slide }) =>
                          slide(h.div.key(id))
                            .style({
                              flexBasis: "min(35%, 140px)",
                              paddingInlineEnd: "6px",
                              boxSizing: "border-box",
                            })
                            .children(
                              h.button
                                .style({
                                  ...controls,
                                  inlineSize: "100%",
                                  blockSize: "100%",
                                  background: palettes[index]![0],
                                  color: "#222",
                                })
                                .attrs({
                                  type: "button",
                                  "aria-current": model.index === index ? "true" : undefined,
                                })
                                .on(
                                  "click",
                                  layout === "free-strip"
                                    ? Message.RequestedStrip({ index })
                                    : Message.RequestedSlide({ index, deferred: false }),
                                )
                                .children(names[index]),
                            ),
                        ),
                      ),
                    ),
                  carousel.previous(h.button).style(controls).children("Previous thumbnails"),
                  carousel.next(h.button).style(controls).children("Next thumbnails"),
                ),
          }),
    );
  },
});

/** Base photo props for the workbench and component tests. */
export const photoProps = {
  index: 0,
  slides: names.map((id) => ({ id })),
  label: "Photo carousel",
  roleDescription: "carousel",
  slideRoleDescription: "slide",
  indicatorsLabel: "Choose photo",
  keyboard: true,
} satisfies CarouselProps;

/** Photo props for a looping, fading slideshow that plays. */
export const slideshowProps = {
  ...photoProps,
  transition: "fade",
  playing: true,
  loop: true,
  interval: 1000,
  playLabel: "Play slideshow",
  pauseLabel: "Pause slideshow",
} satisfies CarouselProps;

/** Carousel workbench variants with generated artwork. */
export const CarouselCases = Case.make(CarouselExample, {
  photo: { props: photoProps },
  fade: { props: slideshowProps },
  "fade-paused": { props: { ...slideshowProps, playing: false } },
  "fade-window": { props: { ...photoProps, layout: "window", transition: "fade" } },
  "loop-three": { props: { ...photoProps, slides: photoProps.slides.slice(0, 3), loop: true } },
  "catch-settle": { props: { ...photoProps, layout: "synced", mouse: true, skipSnaps: true } },
  "fade-finite": { props: { ...slideshowProps, loop: false } },
  cards: { props: { ...photoProps, layout: "cards", slidesToScroll: "auto" } },
  "cards-autoplay": {
    props: {
      ...slideshowProps,
      transition: "slide",
      loop: false,
      layout: "cards",
      slidesToScroll: "auto",
      mouse: true,
    },
  },
  loop: {
    props: { ...photoProps, layout: "loop", loop: true, slidesToScroll: "auto", mouse: true },
  },
  "auto-height": { props: { ...photoProps, autoHeight: true, mouse: true, skipSnaps: true } },
  "free-strip": { props: { ...photoProps, layout: "free-strip" } },
  "free-rail": {
    props: { ...photoProps, layout: "loop", loop: true, dragFree: true, mouse: true },
  },
  "free-drag": { props: { ...photoProps, dragFree: true, mouse: true } },
  "free-drag-delayed": {
    props: { ...photoProps, dragFree: true, mouse: true, swipeResponse: 1 },
  },
  "free-drag-deferred": {
    props: { ...photoProps, dragFree: true, mouse: true, swipeResponse: 3 },
  },
  "free-drag-refused": {
    props: { ...photoProps, dragFree: true, mouse: true, swipeResponse: "refuse" },
  },
  rtl: { props: { ...photoProps, direction: "rtl" } },
  vertical: { props: { ...photoProps, orientation: "vertical" } },
  variable: { props: { ...photoProps, layout: "variable", align: "center" } },
  synced: { props: { ...photoProps, layout: "synced" } },
  mouse: { props: { ...photoProps, mouse: true, layout: "variable" } },
  "skip-snaps": { props: { ...photoProps, mouse: true, layout: "variable", skipSnaps: true } },
});

const NestedMessage = UiSchema.TaggedEnum({ RequestedPage: { index: Schema.Int } });

const CarouselInPager = Html.component({
  name: "CarouselInPager",
  props: ExampleProps,
  model: Schema.Struct({ index: Schema.Int }),
  message: NestedMessage,
}).make({
  init: () => ({ index: 0 }),
  update: { RequestedPage: ($, { index }) => $.evolve({ index }) },
  view: (h, { index }) =>
    Pager(h, {
      props: { index, min: 0, max: 2, mouse: true, label: "Outer Pager", roleDescription: "pager" },
      onEmit: { RequestedPage: ({ index }) => NestedMessage.RequestedPage({ index }) },
      view: (pager) =>
        pager.root(h.section).children(
          pager.next(h.button).style(controls).children("Next page"),
          pager.viewport(h.div).children(
            pager.track(h.div).children(
              pager.pages.map(({ index, page }) =>
                page(h.div.key(String(index))).children(
                  h.h1("Page " + (index + 1)),
                  CarouselExample(h, {
                    key: String(index),
                    props: { ...h.props, mouse: true },
                  }),
                ),
              ),
            ),
          ),
        ),
    }),
});

/** A Carousel mounted inside each rendered Pager page. */
export const CarouselInPagerCases = Case.make(CarouselInPager, {
  nested: { props: photoProps },
});
