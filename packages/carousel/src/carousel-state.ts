import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { DirectionProvider } from "@effect/ui-kit";
import { Schema } from "effect";
import { stepSnap } from "./snaps.ts";

const Index = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const Positive = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const Reason = Schema.Literals(["swipe", "wheel", "button", "keyboard", "indicator", "autoplay"]);

/** A system condition that holds enabled rotation without asking the consumer to stop. */
export const RotationHold = Schema.Literals(["end", "reduced-motion"]);

/** Why enabled rotation is held: the end of a non-looping carousel, or reduced motion. */
export type RotationHold = typeof RotationHold.Type;

const Motion = Schema.Literals(["idle", "swiping", "settling"]);

/** Controlled slide data, motion options, and localized strings for a Carousel. */
export const CarouselProps = Schema.Struct({
  slides: Schema.Array(Schema.Struct({ id: Schema.String })),
  index: Index,
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
  containScroll: Schema.optional(Schema.Boolean),
  slidesToScroll: Schema.optional(Schema.Union([Positive, Schema.Literal("auto")])),
  transition: Schema.optional(Schema.Literals(["slide", "fade"])),
  loop: Schema.optional(Schema.Boolean),
  autoHeight: Schema.optional(Schema.Boolean),
  dragFree: Schema.optional(Schema.Boolean),
  skipSnaps: Schema.optional(Schema.Boolean),
  playing: Schema.optional(Schema.Boolean),
  interval: Schema.optional(Positive),
  pauseOnHover: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
  keyboard: Schema.optional(Schema.Boolean),
  mouse: Schema.optional(Schema.Boolean),
  wheel: Schema.optional(Schema.Boolean),
  preload: Schema.optional(Index),
  label: Schema.String,
  roleDescription: Schema.String,
  slideRoleDescription: Schema.String,
  indicatorsLabel: Schema.optional(Schema.String),
  playLabel: Schema.optional(Schema.String),
  pauseLabel: Schema.optional(Schema.String),
});

/** The Carousel's controlled props. */
export type CarouselProps = typeof CarouselProps.Type;

/** Whether the viewport follows the height of its visible slides. */
export const followsHeight = (props: CarouselProps) =>
  props.autoHeight === true && props.orientation !== "vertical" && props.transition !== "fade";

/**
 * Controlled navigation and playback requests. `RequestedRotation` comes
 * only from the user: the rotation button, or keyboard focus entering the
 * carousel. Both stops latch locally until the user presses Play. Reduced
 * motion and the end of a non-looping carousel hold rotation without a
 * request.
 */
export const CarouselEvents = UiSchema.TaggedEnum({
  RequestedIndex: { index: Index, reason: Reason },
  RequestedRotation: {
    playing: Schema.Boolean,
    reason: Schema.Literals(["button", "focus"]),
  },
});

/** A controlled request from the Carousel. */
export type CarouselEvents = typeof CarouselEvents.Type;

const Geometry = Schema.Struct({
  ids: Schema.Array(Schema.String),
  stops: Schema.Array(Index),
  bySlide: Schema.Array(Index),
  loop: Schema.Boolean,
});

const CarouselModel = Schema.Struct({
  geometry: Schema.NullOr(Geometry),
  visible: Schema.NullOr(Schema.Array(Index)),
  motion: Motion,
  revision: Index,
  rotationBlocked: Schema.Boolean,
  rotationHeld: Schema.NullOr(RotationHold),
  focused: Schema.NullOr(Index),
  intent: Schema.NullOr(
    Schema.Struct({
      from: Index,
      index: Index,
      step: Schema.Int,
      free: Schema.optional(Schema.Boolean),
    }),
  ),
});

const Step = Schema.Literals([-1, 1]);

/** Facts reported by the viewport mount and rendered controls. */
export const CarouselMessage = UiSchema.TaggedEnum({
  MeasuredSlides: Geometry.fields,
  ChangedVisibility: { visible: Schema.Array(Index) },
  ChangedMotion: { motion: Motion },
  PressedControl: { step: Step },
  FocusedIndicator: { index: Index },
  BlurredIndicators: {},
  ChoseIndicator: { index: Index },
  Navigated: { from: Index, index: Schema.NullOr(Index), reason: Reason, step: Schema.Int },
  FinishedGlide: { from: Index, index: Index },
  FocusedWithin: {},
  ChangedRotationHold: { held: Schema.NullOr(RotationHold) },
  PressedRotation: {},
});

/** A fact consumed by the Carousel update. */
export type CarouselMessage = typeof CarouselMessage.Type;

/** Definition shared by the headless component and its update stories. */
export const CarouselDef = Html.component({
  name: "Carousel",
  props: CarouselProps,
  model: CarouselModel,
  events: CarouselEvents,
  message: CarouselMessage,
  reads: { direction: { owner: DirectionProvider, optional: true } },
  restore: false,
});

/** Resolve the controlled index after the slide list shrinks. */
export function selectedIndex(props: CarouselProps) {
  return Math.max(0, Math.min(props.index, props.slides.length - 1));
}

/** Resolve stops for the current slide identities, including before browser measurement. */
export function stopsOf(props: CarouselProps, model: typeof CarouselModel.Type) {
  const geometry = model.geometry;

  if (
    geometry !== null &&
    geometry.ids.length === props.slides.length &&
    props.slides.every(({ id }, index) => geometry.ids[index] === id)
  ) {
    return geometry;
  }

  const indices = props.slides.map((_, index) => index);

  return {
    stops: indices,
    bySlide: indices,
    loop: props.transition === "fade" && props.loop === true && indices.length > 1,
  };
}

/** Controlled navigation and the interaction state shown in headless parts. */
export const carouselBehavior = {
  init: () => ({
    geometry: null,
    visible: null,
    motion: "idle",
    revision: 0,
    rotationBlocked: false,
    rotationHeld: null,
    focused: null,
    intent: null,
  }),
  update: {
    MeasuredSlides: ($, { ids, stops, bySlide, loop }) =>
      $.evolve({ geometry: { ids, stops, bySlide, loop } }),
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ChangedMotion: ($, { motion }) => $.evolve({ motion }),
    PressedControl: ($, { step }) => {
      const { stops, bySlide, loop } = stopsOf($.props, $.model);
      const slot = bySlide[selectedIndex($.props)] ?? 0;
      const next = stepSnap(slot, step, stops.length, loop);
      const index = stops[next];

      return next === slot || index === undefined
        ? $.model
        : $.evolve({
            revision: $.model.revision + 1,
            intent: { from: selectedIndex($.props), index, step },
          }).emit(CarouselEvents.RequestedIndex({ index, reason: "button" }));
    },
    FocusedIndicator: ($, { index }) => $.evolve({ focused: index }),
    BlurredIndicators: ($) => $.evolve({ focused: null }),
    ChoseIndicator: ($, { index }) =>
      index === selectedIndex($.props) || !stopsOf($.props, $.model).stops.includes(index)
        ? $.model
        : $.evolve({ revision: $.model.revision + 1, intent: null }).emit(
            CarouselEvents.RequestedIndex({ index, reason: "indicator" }),
          ),
    Navigated: ($, { from, index, reason, step }) => {
      if (reason === "autoplay" && ($.props.playing !== true || $.model.rotationBlocked))
        return $.model;

      const valid =
        index !== null && from === selectedIndex($.props) && index < $.props.slides.length;

      const next = $.evolve({
        revision: $.model.revision + 1,
        intent: valid ? { from, index, step } : null,
      });

      return valid ? next.emit(CarouselEvents.RequestedIndex({ index, reason })) : next;
    },
    FinishedGlide: ($, { from, index }) =>
      $.props.dragFree !== true ||
      $.props.transition === "fade" ||
      from !== selectedIndex($.props) ||
      from === index ||
      index >= $.props.slides.length
        ? $.model
        : $.evolve({
            revision: $.model.revision + 1,
            intent: { from, index, step: 0, free: true },
          }).emit(CarouselEvents.RequestedIndex({ index, reason: "swipe" })),
    FocusedWithin: ($) => {
      if ($.model.rotationBlocked) return $.model;

      const next = $.evolve({ rotationBlocked: true });

      return $.props.playing === true
        ? next.emit(CarouselEvents.RequestedRotation({ playing: false, reason: "focus" }))
        : next;
    },
    ChangedRotationHold: ($, { held }) => $.evolve({ rotationHeld: held }),
    PressedRotation: ($) => {
      const playing = $.props.playing !== true || $.model.rotationBlocked;

      return $.evolve({ rotationBlocked: !playing }).emit(
        CarouselEvents.RequestedRotation({ playing, reason: "button" }),
      );
    },
  },
} satisfies Pick<Parameters<typeof CarouselDef.make>[0], "init" | "update">;
