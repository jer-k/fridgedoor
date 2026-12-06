import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Carousel } from "@fridgedoor/components/carousel";
import { Schema } from "effect";
import { Look, photoDate, photos, photoWeekday } from "./photo-fixtures.ts";

const wallPhotos = [photos["1011"], photos["695"], photos["837"], photos["1035"], photos["1051"]];

const cardPhotos = {
  gallery: [
    photos["1001"],
    photos["1035"],
    photos["674"],
    photos["1051"],
    photos["429"],
    photos["549"],
  ],
  ambient: [
    photos["699"],
    photos["1051"],
    photos["1001"],
    photos["674"],
    photos["429"],
    photos["549"],
  ],
  "fridge-door": [
    photos["674"],
    photos["1001"],
    photos["699"],
    photos["1051"],
    photos["429"],
    photos["549"],
  ],
};

const initialWallPhoto = { gallery: 0, ambient: 1, "fridge-door": 2 };

const CarouselDemoProps = Schema.Struct({
  look: Look,
  layout: Schema.Literals(["slideshow", "cards", "synced"]),
});

const CarouselDemoMessage = UiSchema.TaggedEnum({
  RequestedCarouselIndex: { index: Schema.Int },
  RequestedCarouselRotation: { playing: Schema.Boolean },
});

export const CarouselDemo = Html.component({
  name: "CarouselDemo",
  props: CarouselDemoProps,
  model: Schema.Struct({ index: Schema.Int, playing: Schema.Boolean }),
  message: CarouselDemoMessage,
}).make({
  init: ({ props }) => ({
    index: props.layout === "slideshow" ? initialWallPhoto[props.look] : 0,
    playing: props.layout === "slideshow",
  }),
  update: {
    RequestedCarouselIndex: ($, { index }) => $.evolve({ index }),
    RequestedCarouselRotation: ($, { playing }) => $.evolve({ playing }),
  },
  view: (h, model) => {
    const { layout, look } = h.props;
    const slideshow = layout === "slideshow";
    const album = layout === "cards" ? cardPhotos[look] : wallPhotos;
    const current = album[model.index]!;
    const cards = layout === "cards";
    const ambientWall = slideshow && look === "ambient";

    return Carousel(h, {
      props: {
        slides: album,
        index: model.index,
        label: slideshow ? "Memories slideshow" : "Recent photos",
        roleDescription: "carousel",
        slideRoleDescription: "photo",
        indicatorsLabel: cards ? undefined : "Choose a photo",
        keyboard: true,
        mouse: true,
        transition: slideshow ? "fade" : "slide",
        slidesToScroll: cards ? "auto" : 1,
        loop: slideshow,
        playing: model.playing,
        interval: 2000,
        playLabel: "Play slideshow",
        pauseLabel: "Pause slideshow",
      },
      onEmit: {
        RequestedIndex: ({ index }) => CarouselDemoMessage.RequestedCarouselIndex({ index }),
        RequestedRotation: ({ playing }) =>
          CarouselDemoMessage.RequestedCarouselRotation({ playing }),
      },
      view: (carousel) =>
        carousel
          .root(h.section)
          .class("photo-carousel")
          .attrs({
            "data-look": look,
            "data-density": slideshow ? "wall" : undefined,
            "data-photo-layout": layout,
          })
          .children(
            slideshow ? undefined : h.h2.class("photo-carousel-heading").children("Recent photos"),
            carousel.viewport(h.div).children(
              carousel.track(h.div).children(
                carousel.slides.map(({ id, index, slide, panel, near }) => {
                  const photo = album[index]!;

                  return slide(h.div.key(id))
                    .attr("aria-label", photo.caption)
                    .children(
                      panel(h.div)
                        .class("photo-carousel-panel")
                        .children(
                          h.figure.attr("data-part", "photo-frame").children(
                            near
                              ? h.img
                                  .attrs({
                                    src: photo.display.url,
                                    srcset: `${photo.thumb.url} ${photo.thumb.width}w, ${photo.display.url} ${photo.display.width}w, ${photo.zoom.url} ${photo.zoom.width}w`,
                                    sizes: cards ? "(max-width: 559px) 94vw, 45vw" : "100vw",
                                    alt: photo.alt,
                                    width: String(photo.width),
                                    height: String(photo.height),
                                    draggable: "false",
                                  })
                                  .style({
                                    objectPosition: photo.id === "1001" ? "75% center" : undefined,
                                  })
                              : undefined,
                            ambientWall
                              ? undefined
                              : h.figcaption
                                  .attr("data-part", "caption")
                                  .children(
                                    h.span.class("photo-caption-title").children(photo.caption),
                                    h.time.attr("datetime", photo.date).children(photoDate(photo)),
                                  ),
                          ),
                        ),
                    );
                }),
              ),
            ),
            ambientWall
              ? h.div
                  .attr("data-part", "caption")
                  .children(
                    h.span.class("photo-caption-title").children(current.caption),
                    h.time.attr("datetime", current.date).children(photoDate(current)),
                  )
              : undefined,
            slideshow && look !== "gallery"
              ? h.div
                  .class("photo-wall-date")
                  .children(
                    h.span.children(photoWeekday(current)),
                    look === "fridge-door"
                      ? h.time.attr("datetime", current.date).children(photoDate(current))
                      : undefined,
                  )
              : undefined,
            h.div
              .class("photo-carousel-controls")
              .children(
                carousel
                  .previous(h.button)
                  .attr("aria-label", "Previous photo")
                  .children(
                    h.span.class("photo-icon photo-icon-previous").attr("aria-hidden", "true"),
                  ),
                slideshow
                  ? carousel
                      .rotation(h.button)
                      .children(
                        h.span
                          .class(
                            carousel.playing
                              ? "photo-icon photo-icon-pause"
                              : "photo-icon photo-icon-play",
                          )
                          .attr("aria-hidden", "true"),
                      )
                  : undefined,
                carousel
                  .next(h.button)
                  .attr("aria-label", "Next photo")
                  .children(h.span.class("photo-icon photo-icon-next").attr("aria-hidden", "true")),
              ),
            cards
              ? undefined
              : carousel.indicators(h.div).children(
                  carousel.tabs.map(({ id, index, indicator }) => {
                    const photo = album[index]!;

                    return indicator(h.button.key(id))
                      .attr("aria-label", photo.caption)
                      .children(
                        slideshow
                          ? h.span.attrs({ "data-part": "dot", "aria-hidden": "true" })
                          : h.img.attrs({ src: photo.thumb.url, alt: "", draggable: "false" }),
                      );
                  }),
                ),
            carousel.announcer(h.p).class("photo-sr-only").children(current.caption),
          ),
    });
  },
});
