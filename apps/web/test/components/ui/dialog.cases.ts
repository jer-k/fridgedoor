import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { DialogInteraction, DialogTrigger } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Dialog, type DialogPart } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./dialog.cases.css";

/** Every dialog the showcase can open. */
export const dialogKinds = [
  "short",
  "titleRef",
  "description",
  "long",
  "readOnly",
  "longText",
  "longLabels",
  "longTitle",
  "refuses",
  "nested",
  "elsewhere",
  "required",
  "requiredLast",
  "emptying",
] as const;

const Kind = Schema.Literals(dialogKinds);

type Kind = typeof Kind.Type;

const Title = Html.ref("ExampleDialogTitle", "h2");

const Message = UiSchema.TaggedEnum({
  ClickedFocusTitle: {},
  OpenedDialog: { kind: Kind },
  PressedElsewhere: { method: DialogInteraction },
  ClosedDialog: {},
  EmptiedDialog: {},
  SubmittedDialog: {},
  SubmittedRequired: { label: Schema.String, value: Schema.String },
  RefusedClose: {},
  DiscardedChanges: {},
  OpenedRecipe: {},
  ClosedRecipe: {},
  SubmittedRecipe: {},
  EditedField: { name: Schema.String, value: Schema.String },
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  open: Schema.NullOr(Kind),
  method: Schema.NullOr(DialogInteraction),
  recipe: Schema.Boolean,
  refused: Schema.Int,
  saved: Schema.Int,
  recipes: Schema.Int,
  tried: Schema.Boolean,
  emptied: Schema.Boolean,
  values: Schema.Record(Schema.String, Schema.String),
});

type Model = typeof model.Type;

const init = (): Model => ({
  open: null,
  method: null,
  recipe: false,
  refused: 0,
  saved: 0,
  recipes: 0,
  tried: false,
  emptied: false,
  values: {},
});

const names: Record<Kind, string> = {
  short: "Rename list",
  titleRef: "Show list",
  description: "Add dinner",
  long: "Plan the party",
  readOnly: "Show event",
  longText: "Read house rules",
  longLabels: "Move dinner",
  longTitle: "Show long title",
  refuses: "Edit note",
  nested: "Edit dinner",
  elsewhere: "Add chore",
  required: "Name a shelf",
  requiredLast: "Add a gift",
  emptying: "Delete list",
};

type Close = DialogPart<Message>;

const field = (
  h: Html.H<Message>,
  values: Model["values"],
  label: string,
  initial = "",
  error?: string,
) =>
  Field(h, {
    key: label,
    label,
    error,
    control: (control) =>
      Input(h, {
        field: control,
        value: values[label] ?? initial,
        onInput: (value) => Message.EditedField({ name: label, value }),
      }),
  });

/** A form that refuses to save while its last field is empty. */
const requiredDialog = (
  h: Html.H<Message>,
  state: Model,
  opener: Omit<Parameters<typeof Dialog<Message>>[1], "title" | "children" | "actions">,
  title: string,
  others: ReadonlyArray<string>,
  label: string,
  initial: string,
) => {
  const value = state.values[label] ?? initial;
  const missing = state.tried && value.trim() === "";

  return Dialog(h, {
    ...opener,
    title,
    onSubmit: Message.SubmittedRequired({ label, value }),
    children: [
      ...others.map((other) => field(h, state.values, other)),
      field(
        h,
        state.values,
        label,
        initial,
        missing ? "Write something here before saving." : undefined,
      ),
    ],
    actions: cancelSave(h, "Save"),
  });
};

const text = <M>(h: Html.H<M>, content: string) =>
  h.p.key(content).class("fd-dialog-text").children(content);

const partyFields = [
  "Who is coming",
  "When it starts",
  "When it ends",
  "Where it happens",
  "Food",
  "Drinks",
  "Cake",
  "Candles",
  "Plates and cups",
  "Games",
  "Music",
  "Presents",
  "Who sets up",
  "Who cleans up",
];

const houseRules = [
  "Shoes come off at the door and go on the rack, not in the hallway.",
  "Whoever cooks does not wash up. Whoever washes up picks the music.",
  "Screens stay off the table from the first plate to the last.",
  "Wet towels go on the hooks, and swimming things go on the line.",
  "The cat is fed at seven and at six, and never twice, whatever she says.",
  "Bins go out on Wednesday night, green lid every other week.",
  "Borrowed chargers come back to the drawer they came from.",
  "Lights off in empty rooms, and the porch light off before bed.",
  "Friends are welcome. Tell someone first if they are staying to eat.",
  "Anyone who finishes the milk writes it on the list.",
];

const cancelSave = (h: Html.H<Message>, save: string) => (close: Close) => [
  Button(h, { key: "cancel", label: "Cancel", part: close }),
  Button(h, { key: "save", label: save, variant: "primary", type: "submit" }),
];

const dialog = (h: Html.H<Message>, kind: Kind, state: Model) => {
  const shared = {
    id: `dialog-${kind}`,
    open: state.open === kind,
    onClose: Message.ClosedDialog(),
  };

  const opener = {
    ...shared,
    onOpen: Message.OpenedDialog({ kind }),
    trigger: (part: Close) => Button(h, { label: names[kind], part }),
  };

  const submit = Message.SubmittedDialog();

  switch (kind) {
    case "short":
      return Dialog(h, {
        ...opener,
        title: "Rename list",
        onSubmit: submit,
        children: [field(h, state.values, "List name", "Groceries")],
        actions: cancelSave(h, "Save"),
      });
    case "titleRef":
      return Dialog(h, {
        ...opener,
        title: "Shopping list",
        titleRef: Title,
        children: [
          text(h, "Tea, coffee and milk"),
          Button(h, { label: "Focus title", onPress: Message.ClickedFocusTitle() }),
        ],
        actions: (close) => [Button(h, { label: "Close", part: close })],
      });
    case "description":
      return Dialog(h, {
        ...opener,
        title: "Add dinner",
        description: "For Tuesday",
        onSubmit: submit,
        children: [field(h, state.values, "Dinner name")],
        actions: cancelSave(h, "Save"),
      });
    case "long":
      return Dialog(h, {
        ...opener,
        title: "Plan the party",
        description: "Saturday afternoon",
        keepOpenOnOutsidePress: true,
        onSubmit: submit,
        children: partyFields.map((label) => field(h, state.values, label)),
        actions: cancelSave(h, "Save plan"),
      });
    case "readOnly":
      return Dialog(h, {
        ...opener,
        title: "Piano lesson",
        focusTitle: true,
        children: [text(h, "Thursday, 4:30 – 5:15 PM"), text(h, "Kit · Ms. Alvarez’s house")],
        actions: (close) => [Button(h, { label: "Close", part: close })],
      });
    case "longText":
      return Dialog(h, {
        ...opener,
        title: "House rules",
        description: ["For ", { strong: "Robin" }, " and ", { strong: "Taylor" }, "."],
        focusTitle: true,
        children: houseRules.map((rule) => text(h, rule)),
        actions: (close) => [Button(h, { label: "Close", part: close })],
      });
    case "longLabels":
      return Dialog(h, {
        ...opener,
        title: "Move dinner",
        onSubmit: submit,
        children: [text(h, "Slow-cooked chicken and vegetable casserole moves to Friday.")],
        actions: (close) => [
          Button(h, { key: "keep", label: "Keep it on Tuesday evening", part: close }),
          Button(h, {
            key: "move",
            label: "Move it and update the grocery list",
            variant: "primary",
            type: "submit",
          }),
        ],
      });
    case "longTitle":
      return Dialog(h, {
        ...opener,
        title: "Supercalifragilisticexpialidocioushouseholdcelebration",
        description: "Pneumonoultramicroscopicsilicovolcanoconiosisawareness",
        children: [text(h, "Donaudampfschifffahrtsgesellschaftskapitänskajüte")],
        actions: (close) => [Button(h, { label: "Close", part: close })],
      });
    case "refuses":
      return Dialog(h, {
        ...opener,
        onClose: Message.RefusedClose(),
        title: "Edit note",
        onSubmit: submit,
        children: [
          field(h, state.values, "Note", "Feed the cat"),
          h.p
            .key("status")
            .class("fd-dialog-text")
            .attr("role", "status")
            .children(state.refused > 0 ? "Save or discard your changes first." : ""),
          h.div.key("discard").children(
            Button(h, {
              label: "Discard",
              variant: "danger",
              onPress: Message.DiscardedChanges(),
            }),
          ),
        ],
        actions: (close) => [
          Button(h, { key: "cancel", label: "Cancel", part: close }),
          Button(h, { key: "save", label: "Save", variant: "primary", type: "submit" }),
        ],
      });
    case "nested":
      return Dialog(h, {
        ...opener,
        title: "Edit dinner",
        onSubmit: submit,
        children: [
          field(h, state.values, "Dinner name", "Tacos"),
          Dialog(h, {
            id: "dialog-recipe",
            open: state.recipe,
            onOpen: Message.OpenedRecipe(),
            onClose: Message.ClosedRecipe(),
            onSubmit: Message.SubmittedRecipe(),
            trigger: (part) => Button(h, { label: "Add recipe", icon: plus, part }),
            title: "Add recipe",
            children: [field(h, state.values, "Recipe name")],
            actions: cancelSave(h, "Add"),
          }),
        ],
        actions: cancelSave(h, "Save"),
      });
    case "elsewhere":
      return h.div.class("fd-showcase-row__examples").children(
        DialogTrigger(h, {
          element: h.button.id("chore-trigger").class("fd-dialog-plain"),
          props: { open: shared.open, popupId: shared.id },
          onPress: ({ method }) => Message.PressedElsewhere({ method }),
        }).children(names[kind]),
        Dialog(h, {
          ...shared,
          triggerId: "chore-trigger",
          openMethod: state.method,
          title: "Add chore",
          onSubmit: submit,
          children: [field(h, state.values, "Chore name")],
          actions: cancelSave(h, "Save"),
        }),
      );
    case "emptying":
      return Dialog(h, {
        ...opener,
        title: state.emptied ? "" : "Delete Groceries",
        description: state.emptied ? undefined : "Its items go too.",
        onSubmit: Message.EmptiedDialog(),
        children: state.emptied ? [] : [field(h, state.values, "Reason")],
        actions: (close, initialFocus) =>
          state.emptied
            ? []
            : [
                Button(h, {
                  key: "cancel",
                  label: "Cancel",
                  part: (button) => initialFocus(close(button)),
                }),
                Button(h, { key: "delete", label: "Delete", variant: "danger", type: "submit" }),
              ],
      });
    case "required":
      return requiredDialog(h, state, opener, "Name the shelf", [], "Shelf name", "Cupboard");
    case "requiredLast":
      return requiredDialog(
        h,
        state,
        opener,
        "Gift idea",
        ["For whom", "Occasion", "Where to buy"],
        "Gift",
        "Kite",
      );
  }
};

/**
 * The dialog of one kind and the button that opens it, or every kind when no
 * `kind` is given.
 */
export const DialogExample = Html.component({
  name: "DialogExample",
  props: Schema.Struct({ kind: Schema.optional(Kind) }),
  model,
  message: Message,
}).make({
  init,
  update: {
    ClickedFocusTitle: ($) => $.run(HtmlCommand.focus(Title, () => Component.noop)),
    OpenedDialog: ($, { kind }) =>
      $.evolve({ open: kind, refused: 0, tried: false, emptied: false, values: {} }),
    PressedElsewhere: ($, { method }) => $.evolve({ open: "elsewhere", method, values: {} }),
    ClosedDialog: ($) => $.evolve({ open: null }),
    EmptiedDialog: ($) => $.evolve({ open: null, emptied: true, saved: $.model.saved + 1 }),
    SubmittedDialog: ($) => $.evolve({ open: null, saved: $.model.saved + 1 }),
    SubmittedRequired: ($, { value }) =>
      value.trim() === ""
        ? $.evolve({ tried: true })
        : $.evolve({ open: null, saved: $.model.saved + 1 }),
    RefusedClose: ($) => $.evolve({ refused: $.model.refused + 1 }),
    DiscardedChanges: ($) => $.evolve({ open: null }),
    OpenedRecipe: ($) =>
      $.evolve({ recipe: true, values: { ...$.model.values, "Recipe name": "" } }),
    ClosedRecipe: ($) => $.evolve({ recipe: false }),
    SubmittedRecipe: ($) => $.evolve({ recipe: false, recipes: $.model.recipes + 1 }),
    EditedField: ($, { name, value }) => $.evolve({ values: { ...$.model.values, [name]: value } }),
  },
  view: (h, state) => {
    const { kind } = h.props;
    const output = h.output(`Saved: ${state.saved}, recipes: ${state.recipes}`);
    const draw = (each: Kind) => dialog(h, each, state);

    return kind === undefined
      ? h.div
          .class("fd-showcase")
          .children(
            ShowcaseRow(
              h,
              "Forms",
              draw("short"),
              draw("description"),
              draw("long"),
              draw("refuses"),
              draw("required"),
              draw("requiredLast"),
            ),
            ShowcaseRow(h, "Reading", draw("readOnly"), draw("longText"), draw("titleRef")),
            ShowcaseRow(h, "Long text", draw("longLabels"), draw("longTitle")),
            ShowcaseRow(h, "Nested", draw("nested")),
            ShowcaseRow(h, "Trigger drawn elsewhere", draw("elsewhere")),
            output,
          )
      : h.div
          .class("fd-showcase")
          .style({ padding: "1rem" })
          .children(h.div.class("fd-showcase-row__examples").children(draw(kind)), output);
  },
});

/** Dialog props for the workbench, the story and tests. */
export const dialogExamples = {
  short: { props: { kind: "short" } },
  titleRef: { props: { kind: "titleRef" } },
  description: { props: { kind: "description" } },
  long: { props: { kind: "long" } },
  readOnly: { props: { kind: "readOnly" } },
  longText: { props: { kind: "longText" } },
  longLabels: { props: { kind: "longLabels" } },
  longTitle: { props: { kind: "longTitle" } },
  refuses: { props: { kind: "refuses" } },
  nested: { props: { kind: "nested" } },
  elsewhere: { props: { kind: "elsewhere" } },
  required: { props: { kind: "required" } },
  requiredLast: { props: { kind: "requiredLast" } },
  emptying: { props: { kind: "emptying" } },
} as const;

/** Dialog states as cases. */
export const DialogCases = Case.make(DialogExample, dialogExamples);

/** Dialog's entry in the library overview. */
export const showcase: Showcase = { group: "Overlays", name: "Dialog", component: DialogExample };
