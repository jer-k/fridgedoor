import { Duration, Effect, Schema } from "effect";
import { Command, Component, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { DialogInteraction, DialogTrigger } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { ConfirmDialog } from "../../../src/components/ui/confirm-dialog.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

/** Every question the showcase can ask. */
export const confirmKinds = [
  "delete",
  "primary",
  "pending",
  "failing",
  "long",
  "longLabels",
  "nested",
  "vanishing",
  "elsewhere",
] as const;

const Kind = Schema.Literals(confirmKinds);

type Kind = typeof Kind.Type;

const recipes = ["Tacos", "Mushroom risotto"];

const Message = UiSchema.TaggedEnum({
  Asked: { kind: Kind },
  PressedElsewhere: { method: DialogInteraction },
  Cancelled: {},
  Confirmed: { kind: Kind },
  Finished: {},
  Failed: {},
  OpenedEditor: {},
  ClosedEditor: {},
  AskedAbout: { recipe: Schema.String },
  Removed: { recipe: Schema.String },
  RestoredRecipes: {},
});

type Message = typeof Message.Type;

/** Stands in for the request that does the work, which may fail. */
export class SimulatedWork extends Command.Service<SimulatedWork>()("ConfirmDialogWork", {
  args: { fails: Schema.Boolean },
  success: Message,
}) {
  static readonly layer = this.toLayer(({ fails }) =>
    Effect.as(Effect.sleep(Duration.seconds(2)), fails ? Message.Failed() : Message.Finished()),
  );
}

const model = Schema.Struct({
  open: Schema.NullOr(Kind),
  method: Schema.NullOr(DialogInteraction),
  editor: Schema.Boolean,
  asking: Schema.NullOr(Schema.String),
  recipes: Schema.Array(Schema.String),
  pending: Schema.Boolean,
  failed: Schema.Boolean,
  cancelled: Schema.Int,
  confirmed: Schema.Int,
});

type Model = typeof model.Type;

const init = (): Model => ({
  open: null,
  method: null,
  editor: false,
  asking: null,
  recipes,
  pending: false,
  failed: false,
  cancelled: 0,
  confirmed: 0,
});

type Copy = {
  readonly opener: string;
  readonly title: string;
  readonly message: string;
  readonly confirm: string;
  readonly tone?: "danger" | "primary";
  readonly cancel?: string;
};

const copy: Record<Exclude<Kind, "vanishing">, Copy> = {
  delete: {
    opener: "Delete recipe",
    title: "Delete this recipe?",
    message: "“Tacos” leaves the recipe box. Dinners already planned keep their name.",
    confirm: "Delete recipe",
  },
  primary: {
    opener: "Start a new week",
    title: "Start a new week?",
    message: "This week’s checked chores move to history.",
    confirm: "Start new week",
    tone: "primary",
  },
  pending: {
    opener: "Remove calendar",
    title: "Remove this calendar?",
    message: "Its events leave the household calendar.",
    confirm: "Remove calendar",
  },
  failing: {
    opener: "Remove member",
    title: "Remove Kit?",
    message: "Their tasks stay on the board.",
    confirm: "Remove member",
  },
  long: {
    opener: "Delete long list",
    title: "Delete Donaudampfschifffahrtsgesellschaftskapitänskajüte?",
    message:
      "Every item on it goes too, including the ones nobody has checked off yet, the notes beside them and the aisle each was filed under. Pneumonoultramicroscopicsilicovolcanoconiosis included. You can’t get it back.",
    confirm: "Delete list",
  },
  longLabels: {
    opener: "Stop sharing",
    title: "Stop sharing the grocery list?",
    message: "Other screens stop showing it straight away.",
    confirm: "Stop sharing with every screen",
    cancel: "Keep sharing it for now",
  },
  nested: {
    opener: "Delete recipe",
    title: "Delete this recipe?",
    message: "“Tacos” leaves the recipe box.",
    confirm: "Delete recipe",
  },
  elsewhere: {
    opener: "Clear checked items",
    title: "Clear checked items?",
    message: "The checked groceries leave the list.",
    confirm: "Clear items",
  },
};

const question = (kind: Exclude<Kind, "vanishing">, state: Model) => {
  const { cancel, confirm, message, title, tone } = copy[kind];

  return {
    id: `confirm-${kind}`,
    open: state.open === kind,
    title,
    message,
    confirm: { label: confirm, tone, onPress: Message.Confirmed({ kind }) },
    cancelLabel: cancel,
    onCancel: Message.Cancelled(),
    pending: state.pending && state.open === kind,
    error:
      state.failed && state.open === kind
        ? "Couldn’t remove this member. Check the connection and try again."
        : undefined,
  };
};

const asked = (
  h: Html.H<Message>,
  kind: Exclude<Kind, "vanishing">,
  state: Model,
): View.Node<Message> =>
  ConfirmDialog(h, {
    ...question(kind, state),
    onOpen: Message.Asked({ kind }),
    trigger: (part) => Button(h, { label: copy[kind].opener, part }),
  });

const removal = (h: Html.H<Message>, recipe: string, state: Model): View.Node<Message> =>
  ConfirmDialog(h, {
    id: `confirm-remove-${recipe}`,
    open: state.asking === recipe,
    onOpen: Message.AskedAbout({ recipe }),
    onCancel: Message.Cancelled(),
    trigger: (part) => Button(h, { label: "Remove", accessibleLabel: `Remove ${recipe}`, part }),
    title: `Remove ${recipe}?`,
    message: "It leaves the recipe box.",
    confirm: { label: "Remove recipe", onPress: Message.Removed({ recipe }) },
  });

const example = (h: Html.H<Message>, kind: Kind, state: Model): View.Input<Message, never> => {
  switch (kind) {
    case "vanishing": {
      const rows: ReadonlyArray<View.Element<Message>> = state.recipes.map((recipe) =>
        ListRow(h, { key: recipe, title: recipe, trailing: removal(h, recipe, state) }),
      );

      const list = List(h, { label: "Recipes to remove", children: rows });

      const restore = Button(h, {
        label: "Put recipes back",
        onPress: Message.RestoredRecipes(),
      });

      return h.div.class("fd-showcase-row__examples").children(
        Card(h, {
          title: "Recipes to remove",
          headingLevel: 3,
          children: [list, restore],
        }),
      );
    }

    case "nested":
      return Dialog(h, {
        id: "confirm-editor",
        open: state.editor,
        onOpen: Message.OpenedEditor(),
        onClose: Message.ClosedEditor(),
        trigger: (part) => Button(h, { label: "Edit recipe", part }),
        title: "Edit recipe",
        description: "Tacos",
        children: [asked(h, "nested", state)],
        actions: (close) => [Button(h, { label: "Close", part: close })],
      });
    case "elsewhere":
      return h.div.class("fd-showcase-row__examples").children(
        DialogTrigger(h, {
          element: h.button.id("clear-trigger"),
          props: { open: state.open === kind, popupId: "confirm-elsewhere" },
          onPress: ({ method }) => Message.PressedElsewhere({ method }),
        }).children(copy.elsewhere.opener),
        ConfirmDialog(h, {
          ...question("elsewhere", state),
          triggerId: "clear-trigger",
          openMethod: state.method,
        }),
      );
    default:
      return asked(h, kind, state);
  }
};

const ConfirmDialogExampleNoDeps = Html.component({
  name: "ConfirmDialogExample",
  props: Schema.Struct({ kind: Schema.optional(Kind) }),
  model,
  message: Message,
}).make({
  init,
  update: {
    Asked: ($, { kind }) => $.evolve({ open: kind, failed: false }),
    PressedElsewhere: ($, { method }) => $.evolve({ open: "elsewhere", method }),
    Cancelled: ($) => $.evolve({ open: null, asking: null, cancelled: $.model.cancelled + 1 }),
    Confirmed: ($, { kind }) => {
      if ($.model.pending) return $.model;

      if (kind !== "pending" && kind !== "failing") {
        return $.evolve({
          open: null,
          editor: kind === "nested" ? false : $.model.editor,
          confirmed: $.model.confirmed + 1,
        });
      }

      return $.evolve({ pending: true, failed: false, confirmed: $.model.confirmed + 1 }).run(
        SimulatedWork.make({ fails: kind === "failing" }),
      );
    },
    Finished: ($) => $.evolve({ open: null, pending: false }),
    Failed: ($) => $.evolve({ pending: false, failed: true }),
    OpenedEditor: ($) => $.evolve({ editor: true }),
    ClosedEditor: ($) => $.evolve({ editor: false }),
    AskedAbout: ($, { recipe }) => $.evolve({ asking: recipe }),
    Removed: ($, { recipe }) =>
      $.evolve({
        asking: null,
        recipes: $.model.recipes.filter((each) => each !== recipe),
        confirmed: $.model.confirmed + 1,
      }),
    RestoredRecipes: ($) => $.evolve({ recipes }),
  },
  view: (h, state) => {
    const { kind } = h.props;
    const output = h.output(`Confirmed: ${state.confirmed}, cancelled: ${state.cancelled}`);
    const draw = (each: Kind) => example(h, each, state);

    return kind === undefined
      ? h.div
          .class("fd-showcase")
          .children(
            ShowcaseRow(h, "Tones", draw("delete"), draw("primary")),
            ShowcaseRow(h, "While and after the work", draw("pending"), draw("failing")),
            ShowcaseRow(h, "Long text", draw("long"), draw("longLabels")),
            ShowcaseRow(h, "Over a dialog", draw("nested")),
            ShowcaseRow(h, "Trigger that goes away", draw("vanishing")),
            ShowcaseRow(h, "Trigger drawn elsewhere", draw("elsewhere")),
            output,
          )
      : h.div
          .class("fd-showcase")
          .style({ padding: "1rem" })
          .children(h.div.class("fd-showcase-row__examples").children(draw(kind)), output);
  },
});

/** The example with its stand-in work provided. */
export const ConfirmDialogExample = ConfirmDialogExampleNoDeps.pipe(
  Component.provide(SimulatedWork.layer),
);

/** Confirm dialog props for the workbench, the story and tests. */
export const confirmDialogExamples = {
  delete: { props: { kind: "delete" } },
  primary: { props: { kind: "primary" } },
  pending: { props: { kind: "pending" } },
  failing: { props: { kind: "failing" } },
  long: { props: { kind: "long" } },
  longLabels: { props: { kind: "longLabels" } },
  nested: { props: { kind: "nested" } },
  vanishing: { props: { kind: "vanishing" } },
  elsewhere: { props: { kind: "elsewhere" } },
} as const;

/** Confirm dialog states as cases. */
export const ConfirmDialogCases = Case.make(ConfirmDialogExample, confirmDialogExamples);

/** Confirm dialog's entry in the library overview. */
export const showcase: Showcase = {
  group: "Overlays",
  name: "Confirm dialog",
  component: ConfirmDialogExample,
};
