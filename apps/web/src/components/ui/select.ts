import { Effect, Predicate, Schema, Stream } from "effect";
import { Mount, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Select as KitSelect, SelectItem } from "effect/ui/kit";
import type { FieldPopupControl } from "./field.ts";
import { Icon } from "./icon.ts";
import { check } from "./icons/check.ts";
import { chevronDown } from "./icons/chevron-down.ts";
import { controlClasses } from "./internal/control-look.ts";
import {
  popupPositioner,
  popupRoot,
  popupSpacing,
  popupSurface,
  trackPopupInput,
} from "./internal/popup-look.ts";

export type SelectOption<Value extends string> = {
  /** Unique among the options. An empty string is a choice like any other. */
  readonly value: Value;
  /** The text in the list and, once picked, in the box. */
  readonly label: string;
  /** A second line in the list only, such as who and when. It describes the option. */
  readonly detail?: string | undefined;
  /** Shown muted. It can be highlighted, as screen readers expect, but not picked. */
  readonly disabled?: boolean | undefined;
};

export type SelectOptions<M, Value extends string> = {
  /** Focus the closed trigger with `HtmlCommand.focus`. */
  readonly ref?: Parameters<Html.H<M>["button"]["ref"]>[0] | undefined;
  readonly field: FieldPopupControl<M>;
  /**
   * The picked option, or `null` when nothing is picked yet. The caller owns
   * it. A value that no option has reads "No longer available"; to say more,
   * keep a disabled option for it.
   */
  readonly value: NoInfer<Value> | null;
  readonly options: ReadonlyArray<SelectOption<Value>>;
  /** Maps a pick to a message. Not sent for the option already picked. */
  readonly onSelect: (value: NoInfer<Value>) => NoInfer<M> | undefined;
  /** The muted text while `value` is `null`. "Choose…" by default. */
  readonly placeholder?: string | undefined;
  /** Stops the surrounding form from submitting while `value` is `null`. */
  readonly required?: boolean | undefined;
};

const trigger = `fd-select flex items-center gap-icon enabled:cursor-pointer ${controlClasses}`;

/** Match wider triggers and stay on screen. The doubled selector wins over the shared popup width. */
const popupWidth = [
  "[&&]:min-inline-[min(max(var(--anchor-width),--spacing(40)),var(--available-width))]",
  "[&&]:max-inline-[min(max(var(--anchor-width),--spacing(80)),var(--available-width))]",
].join(" ");

/** The covers scroll with the options, hiding each shadow when that end of the list is visible. */
const scrollShadows = [
  "[--scroll-ink:color-mix(in_srgb,var(--fd-orchard-ink)_16%,transparent)]",
  "[--cover-top:linear-gradient(var(--fd-orchard-surface)_40%,transparent)_top/100%_3rem_no-repeat_local]",
  "[--cover-bottom:linear-gradient(transparent,var(--fd-orchard-surface)_60%)_bottom/100%_3rem_no-repeat_local]",
  "[--shade-top:linear-gradient(var(--scroll-ink),transparent)_top/100%_1rem_no-repeat_scroll]",
  "[--shade-bottom:linear-gradient(transparent,var(--scroll-ink))_bottom/100%_1rem_no-repeat_scroll]",
  "[background:var(--cover-top),var(--cover-bottom),var(--shade-top),var(--shade-bottom),var(--fd-orchard-surface)]",
].join(" ");

const popup = `${popupSurface} ${popupWidth} ${scrollShadows} rounded-control p-1`;

const row =
  "box-border flex min-h-target min-w-0 scroll-my-8 items-center gap-3 rounded-inner px-3 py-2 text-start font-sans text-body select-none tap-transparent touch-manipulation data-highlighted:bg-fill focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus";

const encode = (value: string) => `=${value}`;

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { value: Schema.String },
});

const Events = UiSchema.TaggedEnum({ Picked: { value: Schema.String } });

const SelectState = Html.component({
  name: "LibrarySelectState",
  props: Schema.Struct({
    items: Schema.Array(SelectItem),
    value: Schema.NullOr(Schema.String),
    placeholder: Schema.String,
    disabled: Schema.Boolean,
    required: Schema.Boolean,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  events: Events,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpen: ($) => $.evolve({ open: true }),
    RequestedClose: ($) => $.evolve({ open: false }),
    Picked: ($, { value }) =>
      value === $.props.value ? $.model : $.emit(Events.Picked({ value })),
  },
  parts: (p, model) =>
    p.child(KitSelect, {
      props: {
        open: model.open,
        items: p.props.items,
        value: p.props.value,
        placeholder: p.props.placeholder,
        disabled: p.props.disabled,
        required: p.props.required,
        alignItemWithTrigger: false,
        positionMethod: "fixed",
        sticky: true,
        align: "start",
        ...popupSpacing,
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Picked: ({ value }) => (Predicate.isString(value) ? Message.Picked({ value }) : undefined),
        Settled: () => undefined,
      },
      parts: (select) => select,
    }),
});

/** Dialog initial focus and Escape can focus a trigger below the visible body. */
const revealTrigger = ({ target }: FocusEvent) => {
  if (target instanceof HTMLElement && target.matches('[role="dialog"] .fd-select:focus-visible')) {
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
};

/**
 * Makes a list asked for or closed with the keyboard instant. Exported so
 * scene tests can acknowledge it.
 */
export const TrackSelectInput = Mount.makeStream("TrackSelectInput", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const stop = trackPopupInput(root);

        root.addEventListener("focusin", revealTrigger);

        return () => {
          root.removeEventListener("focusin", revealTrigger);
          stop();
        };
      }),
      (cleanup) => Effect.sync(cleanup),
    ),
  ),
);

/**
 * A box that shows the picked option and opens a list to pick another, such as
 * "Every week" under "Repeat". Use it for one value out of five or more, or out
 * of a list that grows. For two to four short choices use `SegmentedControl`,
 * chips or `RadioCards`, which show them all at once. For things to do, such as
 * "Delete", use a `Menu`. It is built on the kit's `Select` and keeps its own
 * open state. Draw it inside a `Field` with `kind: "popup"`, which gives it its
 * label, hint and error:
 * `Field(h, { key, label, kind: "popup", control: (field) => Select(h, { field, value, options, onSelect }) })`.
 */
export const Select = <M, const Value extends string>(
  h: Html.H<M>,
  options: SelectOptions<M, Value>,
): View.Child<M> => {
  const { field, onSelect } = options;
  const choices = options.options;
  const value = options.value === null ? null : encode(options.value);
  const placeholder = options.placeholder ?? "Choose…";
  const picked = choices.find((choice) => choice.value === options.value);

  return SelectState(h, {
    key: field.disabled ? "disabled" : "enabled",
    props: {
      items: choices.map((choice) => ({
        value: encode(choice.value),
        label: choice.label,
        disabled: choice.disabled,
      })),
      value,
      placeholder,
      disabled: field.disabled,
      required: options.required === true,
    },
    onEmit: {
      Picked: (event) => {
        const chosen = choices.find((choice) => encode(choice.value) === event.value);

        return chosen === undefined ? undefined : onSelect(chosen.value);
      },
    },
    view: (select) =>
      field.labelled(select.label, () => {
        const text = picked?.label ?? (value === null ? placeholder : "No longer available");

        const button = h.button.class(trigger);
        const target = options.ref === undefined ? button : button.ref(options.ref);

        const box = select.trigger(field.part(target)).children(
          h.span
            .class("block min-w-0 truncate")
            .class(picked === undefined && "text-muted")
            .attr("dir", "auto")
            .children(text),
          h.span
            .class("ms-auto flex shrink-0 text-muted")
            .children(Icon(h, { icon: chevronDown, size: "control" })),
        );

        const draw = (choice: SelectOption<Value>) => {
          const item = encode(choice.value);
          const labelId = h.id(`label-${item}`);
          const detailId = h.id(`detail-${item}`);
          const off = choice.disabled === true;

          let element = h.div
            .class(row)
            .class(off ? "cursor-default text-muted" : "cursor-pointer text-ink")
            .attr("aria-labelledby", labelId);

          if (choice.detail !== undefined) {
            element = element.attr("aria-describedby", detailId);
          }

          return select.item({ element, value: item }).children(
            h.span
              .class("grid min-w-0 flex-1 grid-cols-1 gap-label-detail")
              .children(
                h.span
                  .id(labelId)
                  .class("block min-w-0 wrap-anywhere")
                  .children(h.span.attr("dir", "auto").children(choice.label)),
                choice.detail !== undefined &&
                  h.span
                    .id(detailId)
                    .class("block min-w-0 text-caption text-muted wrap-anywhere")
                    .children(h.span.attr("dir", "auto").children(choice.detail)),
              ),
            h.span
              .class("flex w-control-icon shrink-0 justify-center text-accent")
              .attr("aria-hidden", "true")
              .children(item === value && Icon(h, { icon: check, size: "control" })),
          );
        };

        return [
          h.div
            .class(popupRoot)
            .onMount(TrackSelectInput())
            .children(
              box,
              select
                .positioner(h.div.class(popupPositioner).attr("data-swipe-ignore", ""))
                .children(
                  select
                    .popup(h.div.class(popup))
                    .children(
                      select.mounted && choices.map(draw),
                      select.mounted &&
                        choices.length === 0 &&
                        h.div.class("px-3 py-2 text-caption text-muted").children("No choices"),
                    ),
                ),
            ),
        ];
      }),
  });
};
