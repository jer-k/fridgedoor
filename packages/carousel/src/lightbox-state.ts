import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { DialogDismissReason, DialogInteraction } from "@effect/ui-kit";
import { Schema } from "effect";
import { CarouselEvents } from "./carousel-state.ts";

const Dimension = Schema.Finite.check(Schema.isGreaterThan(0));

const Scale = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1));

/** Stable photo ID with natural pixel dimensions. */
export const LightboxSlide = Schema.Struct({
  id: Schema.String,
  width: Dimension,
  height: Dimension,
});

/** Natural pixel dimensions of a Lightbox photo. */
export type LightboxSlide = typeof LightboxSlide.Type;

/** Controlled modal and selection state, natural photo sizes and localized labels. */
export const LightboxProps = Schema.Struct({
  id: Schema.optional(Schema.String),
  openedFrom: Schema.optional(Schema.Struct({ slideId: Schema.String, method: DialogInteraction })),
  open: Schema.Boolean,
  index: Schema.Natural,
  slides: Schema.Array(LightboxSlide),
  maxZoom: Schema.optional(Scale),
  label: Schema.String,
  closeLabel: Schema.String,
  previousLabel: Schema.String,
  nextLabel: Schema.String,
  zoomInLabel: Schema.String,
  zoomOutLabel: Schema.String,
  carouselRoleDescription: Schema.optional(Schema.String),
  slideRoleDescription: Schema.String,
});

/** Controlled props accepted by the headless Lightbox. */
export type LightboxProps = typeof LightboxProps.Type;

const CloseReason = Schema.Literals(["escape", "button", "backdrop", "swipe"]);

const NavigationReason = CarouselEvents.cases.RequestedIndex.fields.reason;

/** Requests to show, dismiss or page the controlled Lightbox. */
export const LightboxEvents = UiSchema.TaggedEnum({
  RequestedOpen: { index: Schema.Natural },
  RequestedClose: { reason: CloseReason },
  RequestedIndex: { index: Schema.Natural, reason: NavigationReason },
});

/** An event emitted to the Lightbox consumer. */
export type LightboxEvents = typeof LightboxEvents.Type;

/** Discrete zoom shortcuts that the mount can apply without storing pan in the model. */
export const ZoomAction = Schema.Literals(["in", "out", "reset"]);

/** Facts reported by the composed Dialog, Carousel, controls and gesture mount. */
export const LightboxMessage = UiSchema.TaggedEnum({
  PressedTrigger: { id: Schema.NullOr(Schema.String) },
  DismissedDialog: { reason: DialogDismissReason },
  SwipedDown: {},
  Navigated: { index: Schema.Natural, reason: NavigationReason },
  PressedZoom: { action: ZoomAction },
  PresentedPhoto: { index: Schema.Natural },
  DeclinedNavigation: { index: Schema.Natural },
  SettledZoom: { id: Schema.String, scale: Scale, limit: Scale },
  FinishedExitAnimation: {},
  ClosedDialog: {},
});

/** A fact processed by the Lightbox update. */
export type LightboxMessage = typeof LightboxMessage.Type;

const Model = Schema.Struct({
  origin: Schema.NullOr(Schema.String),
  pending: Schema.NullOr(Schema.Natural),
  announcement: Schema.NullOr(Schema.Natural),
  zoom: Schema.NullOr(Schema.Struct({ id: Schema.String, scale: Scale, limit: Scale })),
  shortcut: Schema.Struct({ revision: Schema.Natural, action: ZoomAction }),
  presented: Schema.NullOr(Schema.Natural),
  exitReady: Schema.Boolean,
});

/** Headless definition shared by the Lightbox view and update stories. */
export const LightboxDef = Html.component({
  name: "Lightbox",
  props: LightboxProps,
  events: LightboxEvents,
  model: Model,
  message: LightboxMessage,
  restore: false,
});

/** Resolve the current index after a controlled slide list shrinks. */
export const lightboxIndex = (props: LightboxProps) =>
  Math.min(props.index, Math.max(0, props.slides.length - 1));

const closeReasons = {
  "escape-key": "escape",
  "close-watcher": "escape",
  "close-press": "button",
  "outside-press": "backdrop",
  "focus-out": "backdrop",
  "trigger-press": "button",
} as const;

/** Controlled event mapping and settled zoom state used by the controls. */
export const lightboxBehavior = {
  init: () => ({
    origin: null,
    pending: null,
    announcement: null,
    zoom: null,
    shortcut: { revision: 0, action: "reset" },
    presented: null,
    exitReady: false,
  }),
  update: {
    PressedTrigger: ($, { id }) => {
      const index = $.props.slides.findIndex((slide) => slide.id === id);

      return index < 0
        ? $.model
        : $.evolve({
            origin: id,
            pending: null,
            announcement: null,
            presented: null,
            exitReady: false,
          }).emit(LightboxEvents.RequestedOpen({ index }));
    },
    DismissedDialog: ($, { reason }) =>
      $.props.open
        ? $.emit(LightboxEvents.RequestedClose({ reason: closeReasons[reason] }))
        : $.model,
    SwipedDown: ($) =>
      $.props.open ? $.emit(LightboxEvents.RequestedClose({ reason: "swipe" })) : $.model,
    Navigated: ($, { index, reason }) =>
      $.props.open && index < $.props.slides.length && index !== lightboxIndex($.props)
        ? $.evolve({ pending: index }).emit(LightboxEvents.RequestedIndex({ index, reason }))
        : $.model,
    PresentedPhoto: ($, { index }) =>
      $.props.open && index === lightboxIndex($.props)
        ? $.evolve({
            pending: null,
            announcement: $.model.pending === index ? index : null,
            zoom: null,
            presented: index,
            exitReady: false,
          })
        : $.model,
    DeclinedNavigation: ($, { index }) =>
      $.model.pending === index && lightboxIndex($.props) !== index
        ? $.evolve({ pending: null })
        : $.model,
    PressedZoom: ($, { action }) =>
      $.props.open
        ? $.evolve({ shortcut: { revision: $.model.shortcut.revision + 1, action } })
        : $.model,
    SettledZoom: ($, { id, scale, limit }) =>
      $.props.open && $.props.slides[lightboxIndex($.props)]?.id === id
        ? $.evolve({ zoom: { id, scale, limit } })
        : $.model,
    FinishedExitAnimation: ($) =>
      $.props.open ? $.model : $.evolve({ exitReady: true, zoom: null }),
    ClosedDialog: ($) =>
      $.props.open
        ? $.model
        : $.evolve({
            origin: null,
            pending: null,
            announcement: null,
            zoom: null,
            presented: null,
          }),
  },
} satisfies Pick<Parameters<typeof LightboxDef.make>[0], "init" | "update">;
