import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Textarea } from "../../../src/components/ui/textarea.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./textarea.cases.css";

const Message = UiSchema.TaggedEnum({
  UpdatedValue: { value: Schema.String },
  UpdatedTitle: { value: Schema.String },
  OpenedDialog: {},
  ClosedDialog: {},
});

const exampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.optional(Schema.String),
  placeholder: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  optional: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  maxLength: Schema.optional(Schema.Int),
  rows: Schema.optional(Schema.Int),
  narrow: Schema.optional(Schema.Boolean),
  pair: Schema.optional(Schema.Boolean),
  dialog: Schema.optional(Schema.Boolean),
});

export const TextareaExample = Html.component({
  name: "TextareaExample",
  props: exampleProps,
  model: Schema.Struct({
    typed: Schema.NullOr(Schema.String),
    title: Schema.String,
    open: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({ typed: null, title: "", open: false }),
  update: {
    UpdatedValue: ($, { value }) => $.evolve({ typed: value }),
    UpdatedTitle: ($, { value }) => $.evolve({ title: value }),
    OpenedDialog: ($) => $.evolve({ open: true }),
    ClosedDialog: ($) => $.evolve({ open: false }),
  },
  view: (h, model) => {
    const { label, hint, error, optional, disabled, narrow, pair, dialog } = h.props;

    const box = Field(h, {
      key: "box",
      label,
      hint,
      error,
      optional,
      disabled,
      control: (field) =>
        Textarea(h, {
          field,
          value: model.typed ?? h.props.value ?? "",
          onInput: (value) => Message.UpdatedValue({ value }),
          placeholder: h.props.placeholder,
          required: h.props.required,
          maxLength: h.props.maxLength,
          rows: h.props.rows,
          readOnly: h.props.readOnly,
        }),
    });

    const title = Field(h, {
      key: "title",
      label: "Title",
      control: (field) =>
        Input(h, {
          field,
          value: model.title,
          onInput: (value) => Message.UpdatedTitle({ value }),
          placeholder: "Sunday dinner",
        }),
    });

    if (dialog === true) {
      return h.div.children(
        Dialog(h, {
          open: model.open,
          onOpen: Message.OpenedDialog(),
          onClose: Message.ClosedDialog(),
          onSubmit: Message.ClosedDialog(),
          trigger: (part) => Button(h, { label: "Edit recipe notes", part }),
          title: "Recipe notes",
          children: [title, box],
          actions: (close) => [
            Button(h, { key: "cancel", label: "Cancel", part: close }),
            Button(h, { key: "save", label: "Save notes", variant: "primary", type: "submit" }),
          ],
        }),
      );
    }

    if (pair === true) {
      return h.div.class("fd-textarea-cases__pair").children(title, box);
    }

    return h.div.class(narrow === true ? "fd-showcase-narrow" : "").children(box);
  },
});

const notes = { label: "Notes", placeholder: "Anything the family should know" } as const;

const filled = {
  ...notes,
  value: "Swim bags by the door.\nGrandma arrives at four, so tidy the hall first.",
} as const;

const long = Array.from(
  { length: 8 },
  (_, step) => `${step + 1}. Stir the pot, taste it, then let it simmer for another ten minutes.`,
).join("\n");

const groceries = [
  "Milk",
  "Eggs",
  "Bread",
  "Butter",
  "Apples",
  "Bananas",
  "Carrots",
  "Onions",
  "Garlic",
  "Rice",
  "Pasta",
  "Tomatoes",
  "Basil",
  "Parmesan",
  "Olive oil",
  "Flour",
  "Sugar",
  "Salt",
  "Coffee",
  "Tea",
  "Yogurt",
  "Cheese",
  "Chicken",
  "Tofu",
  "Spinach",
  "Lemons",
  "Oats",
  "Dish soap",
  "Foil",
  "Napkins",
].join("\n");

/** Textarea props for the workbench, the story and tests. */
export const textareaExamples = {
  empty: { props: notes },
  filled: { props: filled },
  hint: { props: { ...filled, hint: "Shown on the wall" } },
  error: { props: { ...notes, error: "Write a note first" } },
  disabled: { props: { ...filled, disabled: true } },
  readOnly: { props: { ...filled, label: "Items from removed list", readOnly: true } },
  optional: { props: { ...notes, optional: true } },
  oneRow: { props: { ...notes, label: "Cooking step", rows: 1 } },
  grown: {
    props: {
      label: "Add items",
      value: "Milk\nEggs\nBread\nButter\nApples\nBananas\nCarrots\nRice",
      rows: 2,
    },
  },
  long: { props: { label: "Method", value: long } },
  pasted: { props: { label: "Add items", value: groceries, rows: 2 } },
  unbroken: {
    props: {
      label: "Recipe link",
      value:
        "https://example.com/recipes/supercalifragilisticexpialidocioushouseholdcasserolewithextradumplings",
      narrow: true,
    },
  },
  rightToLeft: { props: { label: "Notes", value: "دجاج مشوي مع الخضار.\nلا تنسَ الخبز." } },
  pair: { props: { ...filled, pair: true } },
  dialog: { props: { label: "Notes", value: groceries, dialog: true } },
} as const;

/** Textarea states as cases. */
export const TextareaCases = Case.make(TextareaExample, textareaExamples);

/**
 * Every state of Textarea, for the library overview. Text past the limit is in
 * the dialog, since axe can't judge the contrast of a box that scrolls.
 */
export const TextareaShowcase = Html.component({
  name: "TextareaShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const show = (key: keyof typeof textareaExamples) =>
      h.div
        .key(key)
        .class("fd-textarea-cases__cell")
        .children(TextareaExample(h, { key, props: textareaExamples[key].props }));

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Empty and filled", show("empty"), show("filled"), show("hint")),
      ShowcaseRow(
        h,
        "States",
        show("error"),
        show("disabled"),
        show("readOnly"),
        show("optional"),
        show("oneRow"),
      ),
      ShowcaseRow(
        h,
        "Long text and right to left",
        show("grown"),
        show("unbroken"),
        show("rightToLeft"),
      ),
      ShowcaseRow(
        h,
        "In a card and a dialog",
        h.div.class("fd-textarea-cases__cell").children(
          Card(h, {
            title: "Leave a note",
            headingLevel: 3,
            children: [TextareaExample(h, { key: "pair", props: textareaExamples.pair.props })],
          }),
        ),
        show("dialog"),
      ),
    );
  },
});

/** Textarea's entry in the library overview. */
export const showcase: Showcase = { group: "Forms", name: "Textarea", component: TextareaShowcase };
