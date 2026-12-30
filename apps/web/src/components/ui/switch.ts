import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Switch as KitSwitch } from "effect/ui/kit";
import type { FieldControl } from "./field.ts";

export type SwitchOptions<M> = {
  readonly field: FieldControl;
  readonly checked: boolean;
  readonly onToggle: (checked: boolean) => NoInfer<M>;
};

const track =
  "group/switch [--fd-ui-spacing:min(0.25rem,4px)] relative m-0 box-border flex h-7 w-12 shrink-0 items-center rounded-pill border border-solid border-transparent bg-transparent p-0 appearance-none touch-manipulation select-none tap-transparent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const rail =
  "pointer-events-none absolute -inset-px box-border rounded-pill border border-solid transition-[background-color,border-color] duration-press ease-out group-focus-visible/switch:duration-0";

const slider =
  "pointer-events-none relative ms-0.5 block size-5.5 motion-safe:transition-[translate] motion-safe:duration-press motion-safe:ease-out group-focus-visible/switch:duration-0";

const knob =
  "box-border block size-full rounded-pill border-2 border-solid border-transparent transition-[background-color] duration-press ease-out group-focus-visible/switch:duration-0";

/**
 * An on or off setting that applies at once, such as "Remind me". Something
 * that is ticked and then saved is a checkbox instead.
 *
 * The thumb slides whenever `checked` changes, except from the keyboard, where
 * it shows at once.
 *
 * It only comes from a `Field` of `kind: "switch"`, which draws the label, hint
 * and error and makes the label toggle it:
 *
 * ```ts
 * Field(h, {
 *   key: "remind",
 *   label: "Remind me",
 *   kind: "switch",
 *   control: (field) => Switch(h, { field, checked, onToggle }),
 * });
 * ```
 */
export const Switch = <M>(h: Html.H<M>, options: SwitchOptions<M>): View.Element<M> => {
  const { checked, field, onToggle } = options;

  return KitSwitch(h, {
    props: { checked, disabled: field.disabled },
    onToggle: (event) => onToggle(event.checked),
    view: (parts) => {
      const button = h.button
        .class(track)
        .class(field.disabled ? "cursor-default opacity-50" : "cursor-pointer");

      const thumb = parts.thumb(h.span.class(knob).class(checked ? "bg-on-accent" : "bg-control"));

      const edge = checked ? "border-accent" : "border-control";

      return View.build(parts.root(field.part(button)), [
        h.span
          .class(rail)
          .class(field.invalid ? "border-danger" : edge)
          .class(checked ? "bg-accent" : "bg-transparent")
          .attr("aria-hidden", "true"),
        h.span
          .class(slider)
          .class(checked ? "translate-x-5 rtl:-translate-x-5" : "translate-x-0")
          .children(thumb),
      ]);
    },
  });
};
