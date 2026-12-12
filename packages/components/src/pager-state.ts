import type { Component } from "effect/ui";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DirectionProvider } from "effect/ui/kit";
import { Schema } from "effect";
import { axisSign, neighbor, releasedPage } from "./internal/gesture.ts";

const Orientation = Schema.Literals(["horizontal", "vertical"]);

const Direction = Schema.Literals(["ltr", "rtl"]);

const GestureReason = Schema.Literals(["swipe", "wheel"]);

const Reason = Schema.Literals(["swipe", "wheel", "button", "keyboard"]);

const Motion = Schema.Literals(["idle", "swiping", "settling"]);

const Index = Schema.Int.check(
  Schema.isBetween({
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
  }),
);

/** Controlled index, input options, and accessible names for a Pager. */
export const PagerProps = Schema.Struct({
  index: Index,
  min: Schema.optional(Index),
  max: Schema.optional(Index),
  overscan: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  orientation: Schema.optional(Orientation),
  direction: Schema.optional(Direction),
  distanceThreshold: Schema.optional(
    Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  ),
  mouse: Schema.optional(Schema.Boolean),
  wheel: Schema.optional(Schema.Boolean),
  keyboard: Schema.optional(Schema.Boolean),
  label: Schema.String,
  roleDescription: Schema.String,
});

/** Controlled index, input options, and accessible names for a Pager. */
export type PagerProps = typeof PagerProps.Type;

/** Requests a new absolute index without changing the controlled prop. */
export const PagerEvents = UiSchema.TaggedEnum({
  RequestedPage: { index: Index, reason: Reason },
});

/** A request emitted by the Pager. */
export type PagerEvents = typeof PagerEvents.Type;

/** Interaction state; the rendered page itself comes from the controlled prop. */
export const PagerModel = Schema.Struct({
  motion: Motion,
  revision: Schema.Int,
  requested: Schema.NullOr(Index),
  announced: Schema.NullOr(Index),
  jumped: Schema.Boolean,
});

/** Interaction state of a Pager. */
export type PagerModel = typeof PagerModel.Type;

/** Facts reported by the Pager controls and viewport mount. */
export const PagerMessage = UiSchema.TaggedEnum({
  PressedControl: {
    step: Schema.Literals([-1, 1]),
    reason: Schema.Literals(["button", "keyboard"]),
  },
  ChangedMotion: { motion: Motion },
  ReleasedGesture: {
    index: Index,
    displacement: Schema.Finite,
    velocity: Schema.Finite,
    reason: GestureReason,
  },
  PresentedPage: {
    index: Index,
    revision: Schema.Int,
    previousIndex: Index,
  },
});

/** A fact handled by the Pager. */
export type PagerMessage = typeof PagerMessage.Type;

/** Fields passed to the viewport mount on each render. */
export const TrackPagerArgs = {
  index: Index,
  min: PagerProps.fields.min,
  max: PagerProps.fields.max,
  pagesBefore: Schema.Int,
  pagesAfter: Schema.Int,
  orientation: Orientation,
  direction: Direction,
  mouse: Schema.Boolean,
  wheel: Schema.Boolean,
  revision: Schema.Int,
};

/** Shared definition for the headless Pager and its update Stories. */
export const PagerDef = Html.component({
  name: "Pager",
  props: PagerProps,
  model: PagerModel,
  events: PagerEvents,
  message: PagerMessage,
  reads: { direction: { owner: DirectionProvider, optional: true } },
  restore: false,
});

/** The default reading direction follows the nearest provider. */
export function directionOf(props: PagerProps, inherited?: "ltr" | "rtl") {
  return props.direction ?? inherited ?? "ltr";
}

/** Interpret root-scoped paging keys in logical reading order. */
export function keyboardStep(
  props: PagerProps,
  direction: "ltr" | "rtl",
  key: string,
  alt: boolean,
): -1 | 1 | undefined {
  if (!props.keyboard) return;

  if (!alt) {
    if (key === "PageUp") return -1;

    if (key === "PageDown") return 1;

    return;
  }

  if (props.orientation === "vertical") {
    if (key === "ArrowUp") return -1;

    if (key === "ArrowDown") return 1;

    return;
  }

  const sign = axisSign("horizontal", direction);

  if (key === "ArrowLeft") return sign === 1 ? -1 : 1;

  if (key === "ArrowRight") return sign;
}

type PagerBehavior = {
  readonly init: () => PagerModel;
  readonly update: {
    readonly [Tag in PagerMessage["_tag"]]: (
      context: Component.Update<
        PagerModel,
        PagerMessage,
        PagerEvents,
        PagerProps,
        {},
        PagerMessage,
        NonNullable<typeof PagerDef.reads>
      >,
      message: Extract<PagerMessage, { readonly _tag: Tag }>,
    ) => PagerModel | Component.Step<PagerModel, PagerMessage, PagerEvents>;
  };
};

/** Controlled request, animation acknowledgement, and announcement behavior. */
export const pagerBehavior: PagerBehavior = {
  init: () => ({ motion: "idle", revision: 0, requested: null, announced: null, jumped: false }),
  update: {
    PressedControl: ($, { step, reason }) => {
      if (reason === "keyboard" && !$.props.keyboard) return $.model;
      const index = neighbor($.props, step);

      if (index === null) return $.model;

      return $.evolve({ revision: $.model.revision + 1, requested: index }).emit(
        PagerEvents.RequestedPage({ index, reason }),
      );
    },
    ChangedMotion: ($, { motion }) => $.evolve({ motion }),
    ReleasedGesture: ($, { index, displacement, velocity, reason }) => {
      const orientation = $.props.orientation ?? "horizontal";
      const direction = directionOf($.props, $.reads.direction?.direction);

      const requested =
        index === $.props.index
          ? releasedPage(
              $.props,
              displacement,
              velocity,
              $.props.distanceThreshold ?? 0.25,
              axisSign(orientation, direction),
            )
          : null;

      const next = $.evolve({ motion: "idle", revision: $.model.revision + 1, requested });

      return requested === null
        ? next
        : next.emit(PagerEvents.RequestedPage({ index: requested, reason }));
    },
    PresentedPage: ($, { index, revision, previousIndex }) => {
      if (index !== $.props.index || revision !== $.model.revision) return $.model;
      const changed = index !== previousIndex;

      return $.evolve({
        requested: null,
        announced: changed ? ($.model.requested === index ? index : null) : $.model.announced,
        jumped: changed ? Math.abs(index - previousIndex) > 1 : $.model.jumped,
      });
    },
  },
};
