import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { FieldControl } from "./field.ts";
import { controlClasses } from "./internal/control-look.ts";
import "./textarea.css";

const classes = [
  "block resize-none wrap-anywhere overflow-y-auto overscroll-contain placeholder:text-muted placeholder:opacity-100 [&[readonly]]:bg-tint",
  "[--fd-textarea-frame:calc(var(--fd-ui-control-pad-y)*2+2px)]",
  "max-h-[min(calc(12lh+var(--fd-textarea-frame)),calc((100dvh-var(--keyboard-inset,0px))/2))]",
  "supports-[field-sizing:content]:[field-sizing:content]",
  "supports-[field-sizing:content]:min-h-[min(max(var(--fd-ui-control-hit),calc(var(--fd-textarea-rows)*1lh+var(--fd-textarea-frame))),calc((100dvh-var(--keyboard-inset,0px))/2))]",
  "supports-[animation-timeline:scroll()]:supports-[not_(font:-apple-system-body)]:overflow-y-hidden",
  "supports-[animation-timeline:scroll()]:supports-[not_(font:-apple-system-body)]:overscroll-auto",
  "supports-[animation-timeline:scroll()]:supports-[not_(font:-apple-system-body)]:[animation:fd-textarea-overflow_linear_both]",
  "supports-[animation-timeline:scroll()]:supports-[not_(font:-apple-system-body)]:[animation-timeline:scroll(self)]",
  controlClasses,
].join(" ");

export interface TextareaOptions<M> {
  readonly field: FieldControl;
  readonly value: string;
  /** The message an edit sends. Apply it in `update` at once, not after a Command. */
  readonly onInput: (value: string) => M;
  /** An example of what to type, such as "One item per line". It never replaces the label. */
  readonly placeholder?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly required?: boolean | undefined;
  /** How many lines it starts with. It grows with its text from there. Defaults to 3. */
  readonly rows?: number | undefined;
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
