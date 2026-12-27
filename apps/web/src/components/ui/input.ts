import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Input as KitInput, type InputElement } from "effect/ui/kit";
import type { FieldControl } from "./field.ts";
import { controlClasses } from "./internal/control-look.ts";
import "./input.css";

const classes = `fd-input block text-ellipsis placeholder:text-muted placeholder:opacity-100 ${controlClasses}`;

const identifier = {
  autocapitalize: "none",
  autocorrect: "off",
  spellcheck: "false",
} as const;

const code = {
  ...identifier,
  type: "text",
  dir: "ltr",
  autocapitalize: "characters",
  inputmode: undefined,
  enterKey: undefined,
} as const;

const kinds = {
  text: {
    type: "text",
    dir: "auto",
    autocapitalize: "sentences",
    autocorrect: "on",
    spellcheck: "true",
    inputmode: undefined,
    enterKey: undefined,
  },
  search: { type: "search", dir: "auto", ...identifier, inputmode: undefined, enterKey: "search" },
  email: {
    type: "email",
    dir: undefined,
    ...identifier,
    inputmode: undefined,
    enterKey: undefined,
  },
  url: { type: "url", dir: undefined, ...identifier, inputmode: undefined, enterKey: undefined },
  password: {
    type: "password",
    dir: undefined,
    ...identifier,
    inputmode: undefined,
    enterKey: undefined,
  },
  numeric: {
    type: "text",
    dir: "ltr",
    ...identifier,
    inputmode: "numeric",
    enterKey: undefined,
  },
  decimal: {
    type: "text",
    dir: "ltr",
    ...identifier,
    inputmode: "decimal",
    enterKey: undefined,
  },
} as const;

/**
 * What is being typed, which picks the keyboard and how the browser helps.
 *
 * `numeric` asks for digits and `decimal` asks for a decimal separator too.
 * Both keep the text as typed. The page parses and validates it.
 * Use `NumberInput` when people should also step the value up or down.
 */
export type InputKind = keyof typeof kinds;

/** Every input kind, for showcases and controls. */
export const inputKinds: ReadonlyArray<InputKind> = [
  "text",
  "search",
  "email",
  "url",
  "password",
  "numeric",
  "decimal",
];

/** What the on-screen keyboard's Enter key says. */
export type InputEnterKey = "done" | "next" | "search" | "send";

/**
 * What a one-line text box holds and reports. There is no way to add classes
 * or styles, and no way to draw one outside a `Field`.
 */
interface InputBase<M> {
  /** The value `Field` hands to `control`, which names and describes the input. */
  readonly field: FieldControl;
  /** An example of what to type, such as "Sheet-pan chicken". It never replaces the label. */
  readonly placeholder?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly required?: boolean | undefined;
  /**
   * Keeps the text readable, focusable and selectable but not editable, for
   * text that is being saved or shown for copying.
   */
  readonly readOnly?: boolean | undefined;
  /** Says what Enter does. A `search` input says "search" unless told otherwise. */
  readonly enterKey?: InputEnterKey | undefined;
  readonly ref?: Parameters<Html.H<M>["input"]["ref"]>[0] | undefined;
}

/** Controlled text by default, or a code read only when its form is submitted. */
export type InputOptions<M> = InputBase<M> &
  (
    | {
        /** What the box shows. Store what `onInput` sends and pass it back. */
        readonly value: string;
        /** The message an edit sends. Apply it in `update` at once, not after a Command. */
        readonly onInput: (value: string) => M;
        /** Defaults to `text`. Use `numeric` for a whole-number keypad. */
        readonly kind?: InputKind | undefined;
        /**
         * The browser's autofill token. Defaults to `off`, since household things
         * are not the user's own details.
         */
        readonly autoComplete?: AutoFill | undefined;
        readonly formOnly?: never;
      }
    | {
        /** Keep the code in the browser. Change resetKey to discard the current entry. */
        readonly formOnly: { readonly name: string; readonly resetKey: string };
        readonly value?: never;
        readonly onInput?: never;
        readonly kind?: never;
        readonly autoComplete?: never;
      }
  );

/**
 * A one-line text box for names, titles, searches, addresses and amounts. Draw
 * it as a `Field`'s control, which gives it its label, hint and error:
 * `Field(h, { key, label, control: (field) => Input(h, { field, value, onInput }) })`.
 */
export const Input = <M>(h: Html.H<M>, options: InputOptions<M>): View.Element<M> => {
  const { field, maxLength, placeholder, ref } = options;
  const kind = options.formOnly === undefined ? kinds[options.kind ?? "text"] : code;
  const enterKey = options.enterKey ?? kind.enterKey;

  let bare: InputElement<M> = field
    .part(h.input.class(classes))
    .attr("type", kind.type)
    .attr("autocomplete", options.autoComplete ?? "off")
    .attr("autocapitalize", kind.autocapitalize)
    .attr("autocorrect", kind.autocorrect)
    .attr("spellcheck", kind.spellcheck);

  if (kind.dir !== undefined) bare = bare.attr("dir", kind.dir);

  if (kind.inputmode !== undefined) bare = bare.attr("inputmode", kind.inputmode);

  if (enterKey !== undefined) bare = bare.attr("enterkeyhint", enterKey);

  if (placeholder !== undefined) bare = bare.attr("placeholder", placeholder);

  if (maxLength !== undefined) bare = bare.attr("maxlength", `${maxLength}`);

  if (options.required === true) bare = bare.attr("required", "");

  if (ref !== undefined) bare = bare.ref(ref);

  const readOnly = options.readOnly === true;

  if (readOnly) bare = bare.attr("readonly", "");

  if (options.formOnly !== undefined) {
    const { name, resetKey } = options.formOnly;

    return View.build(bare.key(resetKey).attr("name", name).disabled(field.disabled), []);
  }

  const { value, onInput } = options;

  const input = KitInput(h, {
    element: bare,
    props: { value, disabled: field.disabled },
    onUpdate: readOnly ? undefined : (event) => onInput(event.value),
  });

  return View.build(input, []);
};
