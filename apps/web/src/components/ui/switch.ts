import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Switch as KitSwitch } from "effect/ui/kit";
import type { FieldControl } from "./field.ts";
import "./switch.css";

/**
 * What a switch shows and does. There is no label, size or style option:
 * `Field` names it, and density tokens size it.
 */
export type SwitchOptions<M> = {
  /** What a `Field` of `kind: "switch"` hands to `control`. */
  readonly field: FieldControl;
  /** Whether the setting is on. The caller owns it. */
  readonly checked: boolean;
  /**
   * Maps a press to a message with the value it asks for. The switch moves only
   * when `checked` does, so keep `checked` to refuse.
   */
  readonly onToggle: (checked: boolean) => NoInfer<M>;
};

const track =
  "fd-switch relative m-0 box-border flex h-7 w-12 shrink-0 items-center rounded-pill border border-solid border-transparent bg-transparent p-0 appearance-none touch-manipulation select-none tap-transparent focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

const rail =
  "fd-switch-track pointer-events-none absolute -inset-px box-border rounded-pill border border-solid";

const slider = "fd-switch-thumb pointer-events-none relative ms-0.5 block size-5.5";

const knob =
  "fd-switch-knob box-border block size-full rounded-pill border-2 border-solid border-transparent";

/**
 * An on or off setting that applies at once, such as "Remind me". Something
 * that is ticked and then saved is a checkbox instead.
 *
 * A pointer or touch press slides the thumb, even when `checked` follows a
 * moment later. A keyboard press, and a change from elsewhere, show at once.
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
