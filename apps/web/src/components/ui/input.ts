import { Effect } from "effect";
import { Mount, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Button as KitButton, Input as KitInput, type InputElement } from "effect/ui/kit";
import type { FieldControl } from "./field.ts";
import { Icon } from "./icon.ts";
import { x } from "./icons/x.ts";
import { controlButtonClasses } from "./internal/control-button.ts";
import { controlClasses } from "./internal/control-look.ts";

const classes = `block text-ellipsis placeholder:text-muted placeholder:opacity-100 autofill-surface ${controlClasses}`;

/** The wrapper stays mounted when clearing removes the button. Keep focus in the field on a tap and restore it on keyboard activation. */
export const FocusSearch = Mount.make("FocusSearch", {}, (root: HTMLElement) =>
  Effect.callback<never>((_, signal) => {
    root.addEventListener(
      "pointerdown",
      (event) => {
        if (event.target instanceof Element && event.target.closest("button"))
          event.preventDefault();
      },
      { signal },
    );
    root.addEventListener(
      "click",
      (event) => {
        if (event.target instanceof Element && event.target.closest("button"))
          root.querySelector("input")?.focus();
      },
      { capture: true, signal },
    );
  }),
);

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

export const inputKinds: ReadonlyArray<InputKind> = [
  "text",
  "search",
  "email",
  "url",
  "password",
  "numeric",
  "decimal",
];

export type InputEnterKey = "done" | "next" | "search" | "send";

interface InputBase<M> {
  readonly field: FieldControl;
  /** An example of what to type, such as "Sheet-pan chicken". It never replaces the label. */
  readonly placeholder?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly required?: boolean | undefined;
  readonly readOnly?: boolean | undefined;
  /** Says what Enter does. A `search` input says "search" unless told otherwise. */
  readonly enterKey?: InputEnterKey | undefined;
  readonly ref?: Parameters<Html.H<M>["input"]["ref"]>[0] | undefined;
}

export type InputOptions<M> = InputBase<M> &
  (
    | {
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
  const search = kind.type === "search";

  let bare: InputElement<M> = field
    .part(h.input.class(classes, search && "search-decoration-none"))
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

  if (readOnly) bare = bare.attr("readonly", "").class("read-only:bg-tint");

  if (options.formOnly !== undefined) {
    const { name, resetKey } = options.formOnly;

    return View.build(bare.key(resetKey).attr("name", name).disabled(field.disabled), []);
  }

  const { value, onInput } = options;
  const canClear = search && value !== "" && !field.disabled && !readOnly;

  if (canClear)
    bare = bare.class("group-ltr/search:pr-control-hit group-rtl/search:pl-control-hit");

  const input = KitInput(h, {
    element: bare,
    props: { value, disabled: field.disabled },
    onUpdate: readOnly ? undefined : (event) => onInput(event.value),
  });

  const box = View.build(input, []);

  if (!search) return box;

  return View.build(
    h.div
      .class("group/search relative isolate grid w-full min-w-0 grid-cols-1")
      .onMount(FocusSearch()),
    [
      box,
      canClear &&
        KitButton(h, { element: h.button.class(controlButtonClasses.end) })
          .attr("aria-label", "Clear search")
          .on("click", () => onInput(""))
          .children(Icon(h, { icon: x, size: "control" })),
    ],
  );
};
