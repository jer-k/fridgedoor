import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DialogInteraction } from "effect/ui/kit";
import { Schema } from "effect";
import { Carousel } from "../src/carousel.ts";
import { Lightbox, LightboxProps, LightboxTrigger } from "../src/lightbox.ts";

const photos = [
  { id: "Dunes", width: 2400, height: 1600, sky: "#fcaa74", ground: "#a4494a" },
  { id: "Glacier", width: 1600, height: 2400, sky: "#cbe9ec", ground: "#335f82" },
  { id: "Pines", width: 2300, height: 1700, sky: "#d2d9ab", ground: "#294d43" },
];

const artwork = photos.map(
  ({ width, height, sky, ground }) =>
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="${sky}"/><circle cx="68" cy="23" r="8" fill="#fff9cf"/><path d="M0 74L22 46 40 64 57 44 100 68V100H0Z" fill="${ground}"/></svg>`,
    ),
);

const button = {
  minInlineSize: "44px",
  minBlockSize: "44px",
  paddingInline: "12px",
  background: "#fff",
  color: "#181818",
  borderRadius: "6px",
};

const CaseProps = Schema.Struct({
  ...LightboxProps.fields,
  hideSecond: Schema.optional(Schema.Boolean),
  strip: Schema.optional(Schema.Boolean),
  photoButton: Schema.optional(Schema.Boolean),
});

const GalleryMessage = UiSchema.TaggedEnum({
  OpenedPhoto: { index: Schema.Int },
  PressedThumbnail: { slideId: Schema.String, method: DialogInteraction },
  PressedPhotoButton: {},
  PagedPhoto: { index: Schema.Int },
  ClosedPhoto: { reason: Schema.String },
});

/** Localized photo data shared by the workbench and component tests. */
export const galleryProps = {
  open: false,
  index: 0,
  slides: photos.map(({ id, width, height }) => ({ id, width, height })),
  label: "Family photos",
  carouselRoleDescription: "photo carousel",
  slideRoleDescription: "photo",
  closeLabel: "Close viewer",
  previousLabel: "Previous photo",
  nextLabel: "Next photo",
  zoomInLabel: "Zoom in",
  zoomOutLabel: "Zoom out",
} satisfies LightboxProps;

const LightboxExample = Html.component({
  name: "LightboxExample",
  props: CaseProps,
  model: Schema.Struct({
    open: Schema.Boolean,
    index: Schema.Int,
    closedBy: Schema.String,
    openedFrom: Schema.optional(
      Schema.Struct({ slideId: Schema.String, method: DialogInteraction }),
    ),
    photoPresses: Schema.Int,
  }),
  message: GalleryMessage,
}).make({
  init: ({ props }) => ({ open: props.open, index: props.index, closedBy: "", photoPresses: 0 }),
  update: {
    OpenedPhoto: ($, { index }) => $.evolve({ open: true, index, closedBy: "" }),
    PressedThumbnail: ($, { slideId, method }) => {
      const index = $.props.slides.findIndex(({ id }) => id === slideId);

      return index < 0
        ? $.model
        : $.evolve({ open: true, index, closedBy: "", openedFrom: { slideId, method } });
    },
    PressedPhotoButton: ($) => $.evolve({ photoPresses: $.model.photoPresses + 1 }),
    PagedPhoto: ($, { index }) => $.evolve({ index }),
    ClosedPhoto: ($, { reason }) => $.evolve({ open: false, closedBy: reason }),
  },
  view: (h, model) => {
    const image = (index: number) =>
      h.img.attrs({ src: artwork[index], alt: photos[index]?.id, draggable: "false" });

    const lightboxId = h.props.strip ? "family-lightbox" : undefined;

    const thumbnail = (element: ReturnType<typeof h.button.style>, index: number) =>
      element
        .style({
          ...button,
          overflow: "hidden",
          padding: "0",
          inlineSize: "min(24vw, 160px)",
          blockSize: "120px",
        })
        .children(
          image(index).style({ inlineSize: "100%", blockSize: "100%", objectFit: "cover" }),
        );

    return h.div.children(
      lightboxId === undefined
        ? undefined
        : Carousel(h, {
            props: {
              ...galleryProps,
              label: "Photo thumbnails",
              roleDescription: "carousel",
              index: model.index,
            },
            view: (carousel) =>
              carousel
                .root(h.section)
                .style({ margin: "24px", maxInlineSize: "516px" })
                .children(
                  carousel.viewport(h.div).children(
                    carousel.track(h.div).children(
                      carousel.slides.map(({ id, index, slide }) =>
                        slide(h.div.key(id))
                          .style({ flexBasis: "33.3333%" })
                          .children(
                            thumbnail(
                              LightboxTrigger(h, {
                                props: {
                                  lightboxId,
                                  slideId: id,
                                  open: model.open && model.openedFrom?.slideId === id,
                                  finalFocus: model.index === index,
                                },
                                onPress: GalleryMessage.PressedThumbnail,
                              }),
                              index,
                            ),
                          ),
                      ),
                    ),
                  ),
                ),
          }),
      Lightbox(h, {
        props: {
          ...h.props,
          id: lightboxId,
          open: model.open,
          index: model.index,
          openedFrom: model.openedFrom,
        },
        onEmit: {
          RequestedOpen: ({ index }) => GalleryMessage.OpenedPhoto({ index }),
          RequestedIndex: ({ index }) => GalleryMessage.PagedPhoto({ index }),
          RequestedClose: ({ reason }) => GalleryMessage.ClosedPhoto({ reason }),
        },
        view: (lightbox) =>
          h.div.children(
            lightboxId === undefined
              ? h.section
                  .attr("aria-label", "Photo thumbnails")
                  .style({ display: "flex", gap: "12px", margin: "24px" })
                  .children(
                    photos.map(({ id }, index) =>
                      index === 1 && h.props.hideSecond
                        ? undefined
                        : thumbnail(lightbox.trigger(id)(h.button.key(id)), index),
                    ),
                  )
              : undefined,
            h.p.children(model.closedBy ? "Closed by " + model.closedBy : ""),
            lightbox.root(h.div)?.children(
              lightbox.backdrop(h.div),
              lightbox.popup(h.div).children(
                h.div
                  .style({ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" })
                  .children(
                    lightbox.close(h.button).style(button).children("Close"),
                    lightbox.previous(h.button).style(button).children("Previous"),
                    lightbox.next(h.button).style(button).children("Next"),
                    h.div
                      .style({ display: "flex", gap: "8px" })
                      .children(
                        lightbox.zoomIn(h.button).style(button).children("+"),
                        lightbox.zoomOut(h.button).style(button).children("−"),
                      ),
                    lightbox
                      .announcer(h.p)
                      .style({ color: "#fff", margin: "0", overflowWrap: "anywhere" })
                      .children(
                        lightbox.announcedIndex === null
                          ? ""
                          : "Photo " + (lightbox.announcedIndex + 1) + " of " + photos.length,
                      ),
                  ),
                lightbox.carousel.root(h.section).children(
                  lightbox.carousel.viewport(h.div).children(
                    lightbox.carousel.track(h.div).children(
                      lightbox.slides.map(({ id, index, slide, zoomable, near }) =>
                        slide(h.div.key(id))
                          .attr("aria-label", id)
                          .style({ position: "relative" })
                          .children(
                            zoomable(h.div).children(
                              near ? image(index).style({ maxInlineSize: "100%" }) : undefined,
                            ),
                            h.props.photoButton
                              ? h.button
                                  .style({
                                    ...button,
                                    position: "absolute",
                                    inset: "40% auto auto 60%",
                                  })
                                  .on("click", GalleryMessage.PressedPhotoButton())
                                  .children("Photo action " + model.photoPresses)
                              : undefined,
                          ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      }),
    );
  },
});

/** Thumbnail grid and mixed-orientation photo viewer workbench cases. */
export const LightboxCases = Case.make(LightboxExample, {
  gallery: { props: galleryProps },
  "thumbnail-strip": { props: { ...galleryProps, strip: true } },
  "interactive-photo": { props: { ...galleryProps, photoButton: true } },
  "portrait-and-landscape": { props: { ...galleryProps, open: true, index: 1 } },
  "missing-trigger": { props: { ...galleryProps, hideSecond: true } },
});
