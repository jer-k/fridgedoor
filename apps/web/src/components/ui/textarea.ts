import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { FieldControl } from "./field.ts";
import { controlClasses } from "./internal/control-look.ts";
import "./textarea.css";

const classes = `fd-textarea block resize-none wrap-anywhere placeholder:text-muted placeholder:opacity-100 ${controlClasses}`;

/**
 * What a box for several lines holds and reports. There is no way to add
 * classes or styles, and no way to draw one outside a `Field`.
 */
export interface TextareaOptions<M> {
  /** The value `Field` hands to `control`, which names and describes the box. */
  readonly field: FieldControl;
  /** What the box shows. Store what `onInput` sends and pass it back. */
  readonly value: string;
  /** The message an edit sends. Apply it in `update` at once, not after a Command. */
  readonly onInput: (value: string) => M;
  /** An example of what to type, such as "One item per line". It never replaces the label. */
  readonly placeholder?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly required?: boolean | undefined;
  /** How many lines it starts with. It grows with its text from there. Defaults to 3. */
  readonly rows?: number | undefined;
  /**
   * Keeps the text readable, focusable and selectable but not editable, for
   * text that is being saved or shown for copying.
   */
  readonly readOnly?: boolean | undefined;
  readonly ref?: Parameters<Html.H<M>["textarea"]["ref"]>[0] | undefined;
}

/**
 * A box for several lines of text, such as notes, an announcement or a pasted
 * shopping list. It grows with its text up to about twelve lines or half the
 * screen, then scrolls. Draw it as a `Field`'s control, which gives it its
 * label, hint and error:
 * `Field(h, { key, label, control: (field) => Textarea(h, { field, value, onInput }) })`.
 */
export const Textarea = <M>(h: Html.H<M>, options: TextareaOptions<M>): View.Element<M> => {
  const { field, maxLength, onInput, placeholder, ref, value } = options;
  const rows = options.rows ?? 3;

  let element = field
    .part(h.textarea.class(classes))
    .attr("rows", `${rows}`)
    .attr("dir", "auto")
    .attr("autocomplete", "off")
    .attr("autocapitalize", "sentences")
    .attr("autocorrect", "on")
    .attr("spellcheck", "true")
    .style({ "--fd-textarea-rows": `${rows}` })
    .value(value);

  if (placeholder !== undefined) element = element.attr("placeholder", placeholder);

  if (maxLength !== undefined) element = element.attr("maxlength", `${maxLength}`);

  if (options.required === true) element = element.attr("required", "");

  if (ref !== undefined) element = element.ref(ref);

  if (options.readOnly === true) element = element.attr("readonly", "");
  else if (!field.disabled) element = element.on("input", (event) => onInput(event.value));

  return View.build(element, []);
};
