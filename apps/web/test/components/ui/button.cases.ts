import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { Button, buttonVariants } from "../../../src/components/ui/button.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { trash2 } from "../../../src/components/ui/icons/trash-2.ts";
import { iconGlyphs } from "./icons.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedButton: {},
  OpenedDialog: {},
  ClosedDialog: {},
});

const model = Schema.Struct({ presses: Schema.Int, open: Schema.Boolean });

const init = () => ({ presses: 0, open: false });

const dialogExample = <M>(
  h: Html.H<M>,
  options: { readonly open: boolean; readonly onOpen: M; readonly onClose: M },
) =>
  Dialog(h, {
    props: { open: options.open },
    onEmit: {
      RequestedOpen: () => options.onOpen,
      RequestedClose: () => options.onClose,
      Settled: () => undefined,
    },
    view: (dialog) =>
      h.div(
        Button(h, { label: "Open settings", part: dialog.trigger }),
        dialog
          .portal(h.div)
          ?.children(
            dialog
              .viewport(h.div.class("fd-showcase-dialog"))
              .children(
                dialog
                  .popup(h.div.class("fd-showcase-dialog__popup"))
                  .children(
                    dialog.title(h.h2).children("Settings"),
                    h.p("A button can open a dialog and close it again."),
                    Button(h, { label: "Close", variant: "primary", part: dialog.close }),
                  ),
              ),
          ),
      ),
  });

export const ButtonExample = Html.component({
  name: "ButtonExample",
  props: Schema.Struct({
    label: Schema.String,
    variant: Schema.Literals(["primary", "secondary", "quiet", "danger"]),
    icon: Schema.optional(Schema.String),
    trailingIcon: Schema.optional(Schema.String),
    accessibleLabel: Schema.optional(Schema.String),
    disabled: Schema.optional(Schema.Boolean),
    pending: Schema.optional(Schema.Boolean),
    opensDialog: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedButton: ($) => $.evolve({ presses: $.model.presses + 1 }),
    OpenedDialog: ($) => $.evolve({ open: true }),
    ClosedDialog: ($) => $.evolve({ open: false }),
  },
  view: (h, { presses, open }) => {
    const { label, variant, accessibleLabel, disabled, pending } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
          h.props.opensDialog === true
            ? dialogExample(h, {
                open,
                onOpen: Message.OpenedDialog(),
                onClose: Message.ClosedDialog(),
              })
            : h.div.children(
                Button(h, {
                  label,
                  variant,
                  accessibleLabel,
                  disabled,
                  pending,
                  icon: iconGlyphs.get(h.props.icon ?? ""),
                  trailingIcon: iconGlyphs.get(h.props.trailingIcon ?? ""),
                  onPress: Message.PressedButton(),
                }),
              ),
        ),
        h.output(`Presses: ${presses}`),
      );
  },
});

const plain = { label: "Save", variant: "secondary" as const };

/** Button props for the workbench, the story and tests. */
export const buttonExamples = {
  primary: { props: { label: "Save", variant: "primary" } },
  secondary: { props: plain },
  quiet: { props: { label: "Cancel", variant: "quiet" } },
  danger: { props: { label: "Delete", variant: "danger", icon: "trash-2" } },
  icons: {
    props: { label: "Add dinner", variant: "primary", icon: "plus", trailingIcon: "chevron-right" },
  },
  repeated: { props: { label: "Edit", variant: "secondary", accessibleLabel: "Edit Tacos" } },
  disabled: { props: { ...plain, disabled: true } },
  pending: { props: { label: "Save dinner", variant: "primary", pending: true } },
  dialog: { props: { ...plain, opensDialog: true } },
  short: { props: { label: "OK", variant: "primary" } },
  long: {
    props: {
      label: "Add the slow-cooked chicken and vegetable casserole to next week",
      variant: "primary",
      icon: "plus",
      narrow: true,
    },
  },
  unbroken: {
    props: { label: "Supercalifragilisticexpialidocioushousehold", variant: "danger" },
  },
  narrow: {
    props: { label: "Add these ingredients to the grocery list", variant: "quiet", narrow: true },
  },
} as const;

/** Button states as cases. */
export const ButtonCases = Case.make(ButtonExample, buttonExamples);

/** Every variant and state of Button, for the library overview. */
export const ButtonShowcase = Html.component({
  name: "ButtonShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedButton: ($) => $.evolve({ presses: $.model.presses + 1 }),
    OpenedDialog: ($) => $.evolve({ open: true }),
    ClosedDialog: ($) => $.evolve({ open: false }),
  },
  view: (h, { presses, open }) => {
    const press = Message.PressedButton();

    const captions = { primary: "Save", secondary: "Edit", quiet: "Cancel", danger: "Delete" };

    const each = (state: { readonly disabled?: boolean; readonly pending?: boolean }) =>
      buttonVariants.map((variant) =>
        Button(h, { key: variant, label: captions[variant], variant, onPress: press, ...state }),
      );

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Variants", ...each({})),
      ShowcaseRow(
        h,
        "With icons",
        Button(h, { label: "Add dinner", variant: "primary", icon: plus, onPress: press }),
        Button(h, { label: "Next week", trailingIcon: chevronRight, onPress: press }),
        Button(h, { label: "Remove", variant: "danger", icon: trash2, onPress: press }),
      ),
      ShowcaseRow(h, "Disabled", ...each({ disabled: true })),
      ShowcaseRow(h, "Pending", ...each({ pending: true })),
      ShowcaseRow(
        h,
        "Opens a dialog",
        dialogExample(h, {
          open,
          onOpen: Message.OpenedDialog(),
          onClose: Message.ClosedDialog(),
        }),
      ),
      ShowcaseRow(
        h,
        "Short, long and unbroken labels in 320px",
        h.div.class("fd-showcase-narrow").children(
          Button(h, { label: "OK", onPress: press }),
          Button(h, {
            label: "Add the slow-cooked chicken and vegetable casserole to next week",
            variant: "primary",
            icon: plus,
            onPress: press,
          }),
          Button(h, {
            label: "Supercalifragilisticexpialidocioushousehold",
            variant: "danger",
            onPress: press,
          }),
        ),
      ),
      h.output(`Presses: ${presses}`),
    );
  },
});

/** Button's entry in the library overview. */
export const showcase: Showcase = { group: "Actions", name: "Button", component: ButtonShowcase };
