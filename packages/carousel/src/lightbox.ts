import { Dialog, DialogTrigger } from "@effect/ui-kit";
import type { DialogTriggerElement, DialogTriggerPress } from "@effect/ui-kit";
import type { View } from "@effect/ui";
import { Carousel } from "./carousel.ts";
import { LightboxDef, LightboxMessage, lightboxBehavior, lightboxIndex } from "./lightbox-state.ts";
import { TrackLightbox } from "./track-lightbox.ts";

export { LightboxEvents, LightboxProps, LightboxSlide } from "./lightbox-state.ts";

const externalTriggerId = (lightboxId: string, slideId: string) =>
  `lightbox-trigger:${encodeURIComponent(lightboxId)}:${encodeURIComponent(slideId)}`;

/** A thumbnail button for a Lightbox rendered elsewhere. Pass the reported press to its openedFrom prop. */
export function LightboxTrigger<Msg, R = never>(
  h: { readonly button: DialogTriggerElement<Msg> },
  options: {
    readonly element?: DialogTriggerElement<Msg, R>;
    readonly props: {
      readonly lightboxId: string;
      readonly slideId: string;
      readonly open: boolean;
      readonly finalFocus?: boolean;
    };
    readonly onPress: (press: {
      readonly slideId: string;
      readonly method: DialogTriggerPress["method"];
    }) => NoInfer<Msg>;
  },
): DialogTriggerElement<Msg, R> {
  const { lightboxId, slideId, open, finalFocus } = options.props;
  const element: DialogTriggerElement<Msg, R> = options.element ?? h.button;

  return DialogTrigger(h, {
    element: element.attrs({
      id: externalTriggerId(lightboxId, slideId),
      "data-part": "trigger",
      "data-final-focus": finalFocus ? lightboxId : undefined,
    }),
    props: { popupId: lightboxId, open },
    onPress: ({ method }) => options.onPress({ slideId, method }),
  });
}

/** Headless modal photo viewer composed from Dialog and Carousel. */
export const LightboxNoDeps = LightboxDef.make({
  ...lightboxBehavior,
  parts: (p, model) => {
    const { props } = p;
    const index = props.open ? lightboxIndex(props) : (model.presented ?? lightboxIndex(props));
    const slide = props.slides[index] ?? null;
    const external = props.id !== undefined && props.openedFrom !== undefined;
    const origin = (external ? props.openedFrom?.slideId : model.origin) ?? slide?.id;
    const triggerId = (id: string) => p.id("trigger", id);

    const thumbnailId = (id: string) =>
      external && props.id !== undefined ? externalTriggerId(props.id, id) : triggerId(id);

    const zoom = model.zoom?.id === slide?.id ? model.zoom : null;

    const action = (part: "zoom-in" | "zoom-out", label: string, disabled: boolean) =>
      p.part("button", (b) =>
        b
          .attrs({ "data-part": part, type: "button", "aria-label": label })
          .disabled(disabled)
          .on("click", LightboxMessage.PressedZoom({ action: part === "zoom-in" ? "in" : "out" })),
      );

    const popup = p.part("div", (b) =>
      b.attr("data-lightbox-popup", "").onMount(
        TrackLightbox({
          open: props.open,
          index,
          count: props.slides.length,
          slide,
          openTrigger: origin === undefined ? null : thumbnailId(origin),
          closeTrigger: slide === null ? null : thumbnailId(slide.id),
          pending: model.pending,
          maxZoom: props.maxZoom,
          shortcut: model.shortcut,
        }),
      ),
    );

    const viewport = p.part(["div", "section"], (b) => b.attr("data-lightbox-viewport", ""));

    const zoomable = p.part("div", (b, id: string, width: number, height: number) =>
      b.attrs({ "data-part": "zoomable", "data-lightbox-photo": id }).style({
        inlineSize: `min(100cqw, calc(100cqh * ${width / height}))`,
        aspectRatio: width + " / " + height,
      }),
    );

    return p.child(Dialog, {
      props: {
        id: props.id,
        open: props.open,
        openMethod: external ? props.openedFrom?.method : undefined,
        triggerId: origin === undefined ? null : thumbnailId(origin),
        holdExit: model.presented !== null && !model.exitReady,
        forceRenderBackdrop: true,
      },
      onEmit: {
        RequestedOpen: ({ triggerId: pressed }) =>
          LightboxMessage.PressedTrigger({
            id: props.slides.find(({ id }) => triggerId(id) === pressed)?.id ?? null,
          }),
        RequestedClose: ({ reason }) => LightboxMessage.DismissedDialog({ reason }),
        Settled: ({ open }) => (open ? undefined : LightboxMessage.ClosedDialog()),
      },
      parts: (dialog) => {
        const frame = {
          root: <B extends View.PartTarget<"dialog">>(
            element: B,
          ): ReturnType<B["attr"]> | undefined =>
            dialog.portal(element.attr("aria-label", props.label).attr("data-lightbox-root", "")),
          backdrop: <B extends View.PartTarget<"div">>(
            element: B,
          ): ReturnType<B["attr"]> | undefined =>
            dialog.backdrop(element.attr("data-lightbox-backdrop", "")),
          popup: <B extends View.PartTarget<"div">>(element: B): ReturnType<B["attr"]> =>
            popup(dialog.popup(element)),
          trigger:
            (id: string) =>
            <B extends View.PartTarget<"button">>(element: B): ReturnType<B["attr"]> => {
              const button = element.attr("id", triggerId(id)).attr("data-part", "trigger");

              return dialog.trigger(
                !external && slide?.id === id ? dialog.finalFocus(button) : button,
              );
            },
          close: <B extends View.PartTarget<"button">>(element: B): ReturnType<B["attr"]> =>
            dialog.close(element.attr("aria-label", props.closeLabel).attr("data-part", "close")),
          zoomIn: action(
            "zoom-in",
            props.zoomInLabel,
            slide === null || (zoom?.scale ?? 1) >= (zoom?.limit ?? props.maxZoom ?? 2),
          ),
          zoomOut: action("zoom-out", props.zoomOutLabel, (zoom?.scale ?? 1) <= 1),
          announcedIndex:
            props.open && (model.pending === index || model.announcement === index) ? index : null,
        };

        return p.child(Carousel, {
          props: {
            slides: props.slides,
            index,
            label: props.label,
            roleDescription: props.carouselRoleDescription ?? "carousel",
            slideRoleDescription: props.slideRoleDescription,
            mouse: true,
            skipSnaps: true,
          },
          onEmit: {
            RequestedIndex: ({ index, reason }) => LightboxMessage.Navigated({ index, reason }),
            RequestedRotation: () => undefined,
          },
          parts: (carousel) => ({
            ...frame,
            carousel: {
              root: carousel.root,
              viewport: <B extends View.PartTarget<"div" | "section">>(
                element: B,
              ): ReturnType<B["attr"]> => viewport(carousel.viewport(element)),
              track: carousel.track,
            },
            slides: carousel.slides.map((part) => ({
              ...part,
              zoomable: <B extends View.PartTarget<"div">>(element: B): ReturnType<B["attr"]> => {
                const { width, height } = props.slides[part.index]!;

                return zoomable(element, part.id, width, height);
              },
            })),
            previous: <B extends View.PartTarget<"button">>(element: B): ReturnType<B["attr"]> =>
              carousel.previous(element.attr("aria-label", props.previousLabel)),
            next: <B extends View.PartTarget<"button">>(element: B): ReturnType<B["attr"]> =>
              carousel.next(element.attr("aria-label", props.nextLabel)),
            announcer: carousel.announcer,
          }),
        });
      },
    });
  },
});

/** Lightbox with no application Layers required. */
export const Lightbox = LightboxNoDeps;
