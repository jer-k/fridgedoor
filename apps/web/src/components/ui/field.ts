import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Field as KitField } from "effect/ui/kit";
import { Icon } from "./icon.ts";
import { circleAlert } from "./icons/circle-alert.ts";
import "./field.css";

const root = "relative m-0 box-border grid min-w-0 grid-cols-1 content-start gap-1.5 font-sans";

const stack = "grid min-w-0 grid-cols-1 gap-1.5";

const name = "m-0 box-border block min-w-0 text-start text-body font-semibold wrap-anywhere";

const row = "relative m-0 box-border flex min-w-0 items-start font-sans";

const slot = "m-0 box-border flex h-target shrink-0 items-center tap-transparent";

const note = "m-0 box-border min-w-0 p-0 text-start text-caption wrap-anywhere";

/**
 * What every control in a `Field` receives. Apply `part` to the element
 * that takes focus: it names it through the label, describes it with the
 * hint and error, marks it invalid and disables it.
 */
export interface FieldControl {
  /**
   * The field's label, without "Optional", hint or error. It is for a part
   * that can only be named with `aria-label`, such as a stepper button.
   */
  readonly label: string;
  readonly part: View.Part<"input" | "textarea" | "select" | "button", []>;
  /** Also true inside a disabled `Fieldset`. Dim and stop the whole control on it. */
  readonly disabled: boolean;
  /** True when marked invalid, with or without an error message. */
  readonly invalid: boolean;
}

/**
 * What a control made of several focusable elements receives, such as a
 * radio or checkbox group. Apply `part` to each of them.
 */
export interface FieldGroupControl extends FieldControl {
  /** Apply to the element around them, so the field's label names the set. */
  readonly group: View.Part<string, []>;
}

/** What a control whose focus moves into a popup receives. Apply `part` to its trigger. */
export interface FieldPopupControl<M> extends FieldControl {
  /**
   * Draws the field's visible label and then what `children` returns. Pass
   * the kit control's own label part, such as `select.label`, so it names the
   * trigger and popup and focuses the trigger on a click. Pass `undefined`
   * when the kit control has none, and name its elements with `label`.
   * Build the other parts inside `children`: a kit popup is only named by a
   * label part applied before it.
   */
  readonly labelled: <R = never>(
    labelPart: View.Part<"div", []> | undefined,
    children: () => ReadonlyArray<View.Input<M, R>>,
  ) => View.Element<M, R>;
}

/** What a field says about its control. */
export interface FieldText {
  /** Tells fields under one parent apart. Use a stable name, never a list index. */
  readonly key: string;
  readonly label: string;
  /** Advice that stays under the control, even beside an error. */
  readonly hint?: string | undefined;
  /** Mark invalid without adding a message when existing guidance covers the problem. */
  readonly invalid?: boolean | undefined;
  /** Marks the control invalid and announces the text. Validate in `update`. */
  readonly error?: string | undefined;
  /** Adds a quiet "Optional" to the label. */
  readonly optional?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  /** Keeps the label for screen readers only, where the surroundings already show it. */
  readonly labelHidden?: boolean | undefined;
}

/**
 * A field's text and its control. `kind` names the control: how it takes
 * focus, and where the label goes.
 */
export type FieldOptions<M, R> = FieldText &
  (
    | {
        /**
         * One focusable element: an input, textarea, native select or button.
         * The label goes above it, except for a `switch`, which it starts the
         * row of, and a `checkbox`, which it follows. Pressing the label of
         * either of those toggles it.
         */
        readonly kind?: "control" | "switch" | "checkbox" | undefined;
        /** Include the enclosing group's hint and error alongside this field's own descriptions. */
        readonly memberOf?: FieldGroupControl | undefined;
        readonly control: (field: FieldControl) => View.Input<M, R>;
      }
    | {
        /** Several focusable elements, such as radios, checkboxes or chips. */
        readonly kind: "group";
        readonly control: (field: FieldGroupControl) => View.Input<M, R>;
      }
    | {
        /** A trigger whose focus moves into a popup, such as a kit `Select`. */
        readonly kind: "popup";
        readonly control: (field: FieldPopupControl<M>) => View.Input<M, R>;
      }
  );

/**
 * The label, hint and error around a form control. Put every input, picker
 * and choice in one, so they are named, described and laid out alike. For
 * several fields under one heading, give each its own `Field`.
 */
export const Field = <M, R = never>(h: Html.H<M>, options: FieldOptions<M, R>): View.Node<M, R> => {
  const { error, hint, key, label, labelHidden, optional } = options;
  const beside = options.kind === "switch" || options.kind === "checkbox";

  const parent =
    options.kind === "group" || options.kind === "popup" ? undefined : options.memberOf;

  const marked = options.invalid === true || parent?.invalid === true;

  return KitField(h, {
    key,
    props: {
      disabled: options.disabled || parent?.disabled,
      invalid: error !== undefined ? true : marked ? undefined : false,
      described: hint !== undefined,
    },
    view: (field): View.Content<M, R> => {
      const { disabled } = field;
      const invalid = field.invalid || marked;

      /** Kit invalid fields always reference an error ID. Only supply it when a message exists. */
      const bind = (part: FieldControl["part"]): FieldControl["part"] => {
        if (!marked && parent === undefined) return part;

        return (element) => {
          const control = part(parent === undefined ? element : parent.part(element));

          return marked && !disabled ? control.attr("aria-invalid", "true") : control;
        };
      };

      const labelClass = [
        name,
        disabled ? "text-muted" : "text-ink",
        labelHidden === true && "sr-only",
        "justify-self-start p-0",
      ]
        .filter(Boolean)
        .join(" ");

      const text =
        optional === true
          ? [
              h.span.class("me-1").children(label),
              " ",
              h.span.class("text-caption font-normal text-muted").children("Optional"),
            ]
          : [label];

      const control = (): ReadonlyArray<View.Input<M, R>> => {
        if (options.kind === "group") {
          return [
            field.legend(h.div.class(labelClass)).children(text),
            options.control({
              part: bind(field.member),
              group: field.group,
              label,
              disabled,
              invalid,
            }),
          ];
        }

        if (options.kind === "popup") {
          const within = field.focusWithin(h.div.class(stack)).children(
            options.control({
              part: bind(field.member),
              disabled,
              invalid,
              label,
              labelled: <R2>(
                labelPart: View.Part<"div", []> | undefined,
                children: () => ReadonlyArray<View.Input<M, R2>>,
              ): View.Element<M, R2> => {
                const bare = h.div.class(labelClass);
                const drawn = labelPart === undefined ? bare : labelPart(bare);

                const drawnLabel = View.build(drawn, text);

                return View.build(h.div.class("contents"), [drawnLabel, ...children()]);
              },
            }),
          );

          return [within];
        }

        return [
          field.label(h.label.class(labelClass)).children(text),
          options.control({ part: bind(field.control), label, disabled, invalid }),
        ];
      };

      const notes = [
        hint !== undefined && field.description(h.p.class(`${note} text-muted`)).children(hint),
        field
          .error(h.p.class(`${note} flex items-start gap-1.5 text-danger`))
          ?.class(beside && "mt-1")
          .children(
            h.span
              .class("flex h-lh shrink-0 items-center")
              .children(Icon(h, { icon: circleAlert })),
            h.span.class("min-w-0").children(error),
          ),
      ];

      if (options.kind === "switch" || options.kind === "checkbox") {
        const last = options.kind === "switch";
        const noted = hint !== undefined || (field.invalid && !disabled);

        const rowLabel = [
          name,
          disabled ? "text-muted" : "cursor-pointer text-ink",
          labelHidden === true
            ? "sr-only p-0"
            : "fd-field-row-label w-full px-0 touch-manipulation select-none tap-transparent",
          labelHidden !== true && noted && "fd-field-row-label--noted",
        ]
          .filter(Boolean)
          .join(" ");

        const press = field
          .label(h.label.class(slot))
          .class(labelHidden === true ? "min-w-target" : last ? "ps-3" : "pe-3")
          .class(!disabled && "cursor-pointer")
          .children(options.control({ part: bind(field.control), label, disabled, invalid }));

        const words = h.div
          .class("grid min-w-0 flex-1 grid-cols-1 content-start")
          .class(labelHidden === true && "min-h-target content-center")
          .children(field.label(h.label.class(rowLabel)).children(text), ...notes);

        return field.root(h.div.class(row)).children(last ? [words, press] : [press, words]);
      }

      return field.root(h.div.class(root)).children(...control(), ...notes);
    },
  });
};
