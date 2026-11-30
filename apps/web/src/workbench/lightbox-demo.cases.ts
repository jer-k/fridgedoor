import { Component, Mount, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Lightbox } from "@fridgedoor/carousel/lightbox";
import { Effect, Schema, Stream } from "effect";
import { Look, photoDate, photos } from "./photo-fixtures.ts";

const album = [
  photos["873"],
  photos["1011"],
  photos["806"],
  photos["1001"],
  photos["837"],
  photos["695"],
  photos["674"],
  photos["1035"],
  photos["870"],
  photos["429"],
  photos["549"],
  photos["699"],
  photos["1051"],
  photos["1066"],
];

const RevealFilmstripPhoto = Mount.make(
  "RevealFilmstripPhoto",
  { args: { index: Schema.Int } },
  (strip: HTMLElement, _initial, changes) =>
    Stream.runForEach(changes, ({ index }) =>
      Effect.callback<void>((resume) => {
        const frame = requestAnimationFrame(() => {
          const thumbnail = strip.children.item(index);

          if (thumbnail !== null) {
            const bounds = strip.getBoundingClientRect();
            const photo = thumbnail.getBoundingClientRect();
            const left = bounds.left + strip.clientLeft;
            const top = bounds.top + strip.clientTop;

            strip.scrollBy({
              left:
                Math.min(0, photo.left - left) +
                Math.max(0, photo.right - left - strip.clientWidth),
              top:
                Math.min(0, photo.top - top) + Math.max(0, photo.bottom - top - strip.clientHeight),
              behavior: "instant",
            });
          }

          resume(Effect.void);
        });

        return Effect.sync(() => cancelAnimationFrame(frame));
      }),
    ).pipe(Effect.as(Component.noop)),
);

const LightboxDemoMessage = UiSchema.TaggedEnum({
  RequestedLightboxOpen: { index: Schema.Int },
  RequestedLightboxIndex: { index: Schema.Int },
  RequestedLightboxClose: {},
  PressedFilmstripPhoto: { index: Schema.Int },
});

const LightboxDemo = Html.component({
  name: "LightboxDemo",
  props: Schema.Struct({ look: Look }),
  model: Schema.Struct({ open: Schema.Boolean, index: Schema.Int }),
  message: LightboxDemoMessage,
}).make({
  init: () => ({ open: false, index: 0 }),
  update: {
    RequestedLightboxOpen: ($, { index }) => $.evolve({ open: true, index }),
    RequestedLightboxIndex: ($, { index }) => $.evolve({ index }),
    RequestedLightboxClose: ($) => $.evolve({ open: false }),
    PressedFilmstripPhoto: ($, { index }) => $.evolve({ index }),
  },
  view: (h, model) => {
    const { look } = h.props;
    const current = album[model.index]!;

    const filmstrip = h.nav
      .class("photo-filmstrip")
      .attrs({ "data-part": "filmstrip", "aria-label": "Album photos" });

    return Lightbox(h, {
      props: {
        ...model,
        slides: album,
        label: "Photo viewer",
        slideRoleDescription: "photo",
        closeLabel: "Close viewer",
        previousLabel: "Previous photo",
        nextLabel: "Next photo",
        zoomInLabel: "Zoom in",
        zoomOutLabel: "Zoom out",
      },
      onEmit: {
        RequestedOpen: ({ index }) => LightboxDemoMessage.RequestedLightboxOpen({ index }),
        RequestedIndex: ({ index }) => LightboxDemoMessage.RequestedLightboxIndex({ index }),
        RequestedClose: () => LightboxDemoMessage.RequestedLightboxClose(),
      },
      view: (lightbox) =>
        h.main
          .class("photo-demo photo-album")
          .attr("data-look", look)
          .children(
            h.h1.children("Family album"),
            h.div.class("photo-album-grid").children(
              album.map((photo) =>
                lightbox
                  .trigger(photo.id)(h.button.key(photo.id))
                  .class("photo-album-card")
                  .children(
                    h.img.attrs({
                      src: photo.thumb.url,
                      alt: "",
                      width: String(photo.thumb.width),
                      height: String(photo.thumb.height),
                      draggable: "false",
                      loading: "lazy",
                    }),
                    h.span.children(photo.caption),
                  ),
              ),
            ),
            lightbox.root(h.dialog.class("photo-viewer"))?.children(
              lightbox.backdrop(h.div),
              lightbox.popup(h.div).children(
                h.header
                  .class("photo-viewer-header")
                  .children(
                    h.p
                      .class("photo-viewer-count")
                      .children(`${model.index + 1} of ${album.length}`),
                    h.div
                      .class("photo-viewer-actions")
                      .children(
                        lightbox
                          .zoomOut(h.button)
                          .children(h.span.attr("aria-hidden", "true").children("−")),
                        lightbox
                          .zoomIn(h.button)
                          .children(h.span.attr("aria-hidden", "true").children("+")),
                        lightbox.close(h.button).children("Close"),
                      ),
                  ),
                h.div.class("photo-viewer-stage").children(
                  lightbox
                    .previous(h.button)
                    .children(
                      h.span.class("photo-icon photo-icon-previous").attr("aria-hidden", "true"),
                    ),
                  lightbox.carousel.root(h.section).children(
                    lightbox.carousel.viewport(h.div).children(
                      lightbox.carousel.track(h.div).children(
                        lightbox.slides.map(({ id, index, slide, zoomable, near }) => {
                          const photo = album[index]!;

                          return slide(h.div.key(id))
                            .attr("aria-label", photo.caption)
                            .children(
                              zoomable(h.div).children(
                                near
                                  ? h.img.attrs({
                                      src: photo.zoom.url,
                                      alt: photo.alt,
                                      width: String(photo.width),
                                      height: String(photo.height),
                                      draggable: "false",
                                    })
                                  : undefined,
                              ),
                            );
                        }),
                      ),
                    ),
                  ),
                  lightbox
                    .next(h.button)
                    .children(
                      h.span.class("photo-icon photo-icon-next").attr("aria-hidden", "true"),
                    ),
                ),
                h.aside
                  .class("photo-viewer-details")
                  .attr("data-part", "info")
                  .children(
                    h.div
                      .class("photo-viewer-caption")
                      .attr("data-part", "caption")
                      .children(
                        h.h2.children(current.caption),
                        h.time.attr("datetime", current.date).children(photoDate(current)),
                        h.a
                          .attrs({
                            href: current.unsplash,
                            target: "_blank",
                            rel: "noopener noreferrer",
                          })
                          .children(current.photographer),
                      ),
                    (model.open
                      ? filmstrip.onMount(RevealFilmstripPhoto({ index: model.index }))
                      : filmstrip
                    ).children(
                      album.map((photo, index) =>
                        h.button
                          .key(photo.id)
                          .attrs({
                            type: "button",
                            "data-part": "thumbnail",
                            "aria-current": index === model.index ? "true" : undefined,
                            "aria-label": photo.caption,
                          })
                          .on("click", LightboxDemoMessage.PressedFilmstripPhoto({ index }))
                          .children(
                            h.img.attrs({ src: photo.thumb.url, alt: "", draggable: "false" }),
                          ),
                      ),
                    ),
                  ),
                lightbox
                  .announcer(h.p)
                  .class("photo-sr-only")
                  .children(
                    lightbox.announcedIndex === null
                      ? ""
                      : `Photo ${lightbox.announcedIndex + 1} of ${album.length}`,
                  ),
              ),
            ),
          ),
    });
  },
});

export const LightboxDemoCases = Case.make(LightboxDemo, {
  "album-gallery": { props: { look: "gallery" } },
  "album-ambient": { props: { look: "ambient" } },
  "album-fridge-door": { props: { look: "fridge-door" } },
});
