import { Effect, Schema, Stream } from "effect";
import { Command, Mount, Subscription, UiSchema, View, type Component } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Popover } from "effect/ui/kit";
import type { FieldPopupControl } from "../field.ts";
import { Icon, type IconGlyph } from "../icon.ts";
import { controlButtonClasses } from "./control-button.ts";
import { controlClasses } from "./control-look.ts";
import {
  popupPositioner,
  popupRoot,
  popupSpacing,
  popupSurface,
  trackPopupInput,
} from "./popup-look.ts";

const Model = Schema.Struct({ open: Schema.Boolean });

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Settled: { open: Schema.Boolean },
  ClickedLabel: {},
});

const Events = UiSchema.TaggedEnum({ Opened: {}, Closed: {} });

const BoxRef = Html.ref("PickerBoxInput", "input");

const closeDisabled = Subscription.make("closeDisabled", Stream.make(Message.RequestedClose()));

/**
 * Whether a typed box's popup is open, and the parts that join the box, the
 * label and the popup. Draw it with `p.child`, and draw its parts with
 * `PickerBox`. It emits `Opened` each time the popup is asked for and `Closed`
 * once it is gone. The popup is drawn before the parent handles `Opened`, and
 * focus goes to what it holds then, so what it opens on must already follow the
 * value while it is closed. Reset it on `Closed`, not on `Opened`. Put `popover.close` on whatever picks a value.
 */
export const PickerState = Html.component({
  name: "PickerState",
  props: Schema.Struct({ disabled: Schema.Boolean }),
  model: Model,
  message: Message,
  events: Events,
  restore: false,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpen: ($) =>
      $.props.disabled ? $.model : $.evolve({ open: true }).emit(Events.Opened()),
    RequestedClose: ($) => $.evolve({ open: false }),
    Settled: ($, { open }) => (open ? $.model : $.emit(Events.Closed())),
    ClickedLabel: ($) => $.run(HtmlCommand.Focus.make({ ref: BoxRef }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model, props }) => [model.open && props.disabled && closeDisabled],
  parts: (p, model) => {
    const labelId = p.id("label");

    const label = p.part("div", (builder) =>
      builder.attr("id", labelId).on("click", Message.ClickedLabel()),
    );

    const box = p.part("input", (builder) => builder.ref(BoxRef).attr("aria-labelledby", labelId));

    return p.child(Popover, {
      props: {
        open: model.open && !p.props.disabled,
        modal: true,
        align: "end",
        ...popupSpacing,
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Settled: ({ open }) => Message.Settled({ open }),
      },
      parts: (popover) => ({ popover, label, box }),
    });
  },
});

/** Makes a keyboard-driven popup instant. Exported so scene tests can acknowledge it. */
export const TrackPickerRoot = Mount.makeStream("TrackPickerRoot", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => trackPopupInput(root)),
      (cleanup) => Effect.sync(cleanup),
    ),
  ),
);

/** What a typed box with a popup shows. */
export type PickerBoxOptions<M> = {
  readonly field: FieldPopupControl<M>;
  /** What `PickerState` hands to its view. */
  readonly picker: Component.Headless.Parts<typeof PickerState>;
  /** Draws the input: apply `field.part` and `picker.box` to the builder it is given. */
  readonly input: (builder: Html.H<M>["input"]) => View.Element<M>;
  readonly icon: IconGlyph;
  /** The end button's name, such as "Choose date for Start date". */
  readonly buttonName: string;
  /** What the popup holds. It takes the width its content asks for. */
  readonly children: ReadonlyArray<View.Input<M>>;
};

const boxClasses = `block pe-target tabular-nums ${controlClasses}`;

/**
 * A `Field`'s label, a box to type in with a button at its end, and the popup
 * that button opens. Focus returns to the button when the popup closes.
 */
export const PickerBox = <M>(h: Html.H<M>, options: PickerBoxOptions<M>): View.Content<M> => {
  const { field, picker } = options;
  const { popover } = picker;

  return field.labelled(picker.label, () => [
    h.div
      .class(popupRoot)
      .onMount(TrackPickerRoot())
      .children(
        h.div.class("relative grid w-full min-w-0 grid-cols-1").children(
          options.input(h.input.class(boxClasses)),
          popover
            .trigger({
              element: h.button.class(controlButtonClasses.end),
              disabled: field.disabled,
            })
            .attr("aria-label", options.buttonName)
            .children(Icon(h, { icon: options.icon, size: 1.25 })),
        ),
        popover.portal(h.div)?.children(
          popover.positioner(h.div.class(popupPositioner)).children(
            popover
              .popup(h.div.class(`${popupSurface} w-max rounded-control p-1`))
              .attr("aria-label", field.label)
              .attr("data-swipe-ignore", "")
              .children(...options.children),
          ),
        ),
      ),
  ]);
};
