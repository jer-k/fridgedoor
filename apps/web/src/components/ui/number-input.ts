import { Effect, Stream } from "effect";
import { Mount, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { NumberField as KitNumberField } from "effect/ui/kit";
import type { FieldControl } from "./field.ts";
import { Icon, type IconGlyph } from "./icon.ts";
import { minus } from "./icons/minus.ts";
import { plus } from "./icons/plus.ts";
import { controlButtonClasses } from "./internal/control-button.ts";
import { controlClasses } from "./internal/control-look.ts";

const classes = `block ps-target pe-target text-center! tabular-nums ${controlClasses}`;

const format = { maximumFractionDigits: 0, useGrouping: false } as const;

/**
 * Makes Enter settle what was typed, as leaving the box does, so the box shows
 * the number that was sent when a form saves it. A box that is disabled for
 * the save would otherwise go on showing the typed text. Focus stays. Exported
 * so scene tests can acknowledge it.
 */
export const SettleOnEnter = Mount.makeStream("SettleOnEnter", {}, (box: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listeners = new AbortController();

        box.addEventListener(
          "keydown",
          ({ isComposing, key, target }) => {
            if (key === "Enter" && !isComposing && target instanceof HTMLInputElement)
              target.dispatchEvent(new FocusEvent("blur"));
          },
          { signal: listeners.signal },
        );

        return listeners;
      }),
      (listeners) => Effect.sync(() => listeners.abort()),
    ),
  ),
);

/**
 * What a number box holds and reports. There is no way to add classes or
 * styles, and no way to draw one outside a `Field`.
 */
export interface NumberInputOptions<M> {
  /** The value `Field` hands to `control`, which names and describes the input. */
  readonly field: FieldControl;
  /** The number shown, or `null` for an empty box. Store what `onChange` sends and pass it back. */
  readonly value: number | null;
  /**
   * The message a change sends. It is sent as each keystroke reads as a
   * number, not on leaving the box, so pressing Enter or Save at once loses
   * nothing. An emptied box sends `null`. A typed number outside `min` and
   * `max` is sent as the nearest limit, though the box shows the typed text
   * until Enter or until it loses focus, and the same limit can be sent again. Apply it in
   * `update` at once, not after a Command.
   */
  readonly onChange: (value: number | null) => M;
  /** A whole number. Leave it out to allow negative numbers. */
  readonly min?: number | undefined;
  /** A whole number. With a `step` above 1, choose one that a step reaches. */
  readonly max?: number | undefined;
  /**
   * A whole number, 1 by default. The buttons and arrow keys land on
   * multiples of it, counted from `min` or 0. As with a native number input,
   * a form does not submit a typed value between them.
   */
  readonly step?: number | undefined;
  readonly required?: boolean | undefined;
}

/**
 * A box for a small whole number, such as minutes, stars or "every 3 days",
 * with buttons that step it where there is no keyboard. Holding a button
 * repeats. The buttons are named for the field, with its label as written, as
 * in "Increase Minutes". Draw it as a `Field`'s control:
 * `Field(h, { key, label, control: (field) => NumberInput(h, { field, value, onChange }) })`.
 */
export const NumberInput = <M>(h: Html.H<M>, options: NumberInputOptions<M>): View.Node<M> => {
  const { field, max, min, onChange, required, value } = options;
  const step = options.step ?? 1;

  return KitNumberField(h, {
    props: {
      value,
      min,
      max,
      step,
      smallStep: step,
      largeStep: step * 10,
      snapOnStep: step !== 1,
      format,
      required,
      disabled: field.disabled,
    },
    onEmit: {
      Updated: (event) => onChange(event.value),
      Committed: () => undefined,
    },
    view: (parts) => {
      const button = (
        part: typeof parts.decrement,
        side: keyof typeof controlButtonClasses,
        icon: IconGlyph,
        verb: "Decrease" | "Increase",
      ) => {
        const element = h.button
          .class(controlButtonClasses[side])
          .attr("aria-label", `${verb} ${field.label}`);

        return View.build(part({ element }), [Icon(h, { icon, size: 1.25 })]);
      };

      const input = View.build(parts.input(field.part(h.input.class(classes))), []);

      const root = parts.root(h.div.class("relative isolate grid w-full min-w-0 grid-cols-1"));

      return View.build(root.onMount(SettleOnEnter()), [
        button(parts.decrement, "start", minus, "Decrease"),
        input,
        button(parts.increment, "end", plus, "Increase"),
      ]);
    },
  });
};
