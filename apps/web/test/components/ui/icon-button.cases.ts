import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button, buttonVariants } from "../../../src/components/ui/button.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { IconButton } from "../../../src/components/ui/icon-button.ts";
import { chevronLeft } from "../../../src/components/ui/icons/chevron-left.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { ellipsis } from "../../../src/components/ui/icons/ellipsis.ts";
import { pencil } from "../../../src/components/ui/icons/pencil.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { trash2 } from "../../../src/components/ui/icons/trash-2.ts";
import { x } from "../../../src/components/ui/icons/x.ts";
import { Toolbar } from "../../../src/components/ui/toolbar.ts";
import { iconGlyphs } from "./icons.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({
  PressedButton: {},
  PressedArrow: { step: Schema.Int },
  OpenedDialog: {},
  ClosedDialog: {},
});

type Message = typeof Message.Type;

const model = Schema.Struct({ presses: Schema.Int, week: Schema.Int, open: Schema.Boolean });

type Model = typeof model.Type;

const init = (): Model => ({ presses: 0, week: 1, open: false });

const weeks = ["Dec 14 – 20", "Dec 21 – 27", "Dec 28 – Jan 3"];

const weekSteps = (h: Html.H<Message>, week: number) =>
  h.div
    .style({
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "calc(var(--fd-ui-spacing) * 2)",
    })
    .children(
      IconButton(h, {
        key: "previous",
        label: "Previous week",
        icon: chevronLeft,
        disabled: week === 0,
        keepFocusWhenDisabled: true,
        onPress: Message.PressedArrow({ step: -1 }),
      }),
      h.p
        .attr("aria-live", "polite")
        .style({ margin: "0", textAlign: "center", fontVariantNumeric: "tabular-nums" })
        .children(weeks[week] ?? ""),
      IconButton(h, {
        key: "next",
        label: "Next week",
        icon: chevronRight,
        disabled: week === weeks.length - 1,
        keepFocusWhenDisabled: true,
        onPress: Message.PressedArrow({ step: 1 }),
      }),
    );

const narrowWeek = (h: Html.H<Message>, week: number) =>
  h.div.class("fd-showcase-narrow").style({ alignItems: "stretch" }).children(weekSteps(h, week));

const dinnerToolbar = (h: Html.H<Message>, press: Message) => {
  const start = [
    Button(h, { key: "save", label: "Save", variant: "primary", onPress: press }),
    Button(h, { key: "cancel", label: "Cancel", variant: "quiet", onPress: press }),
  ];

  const end = [
    IconButton(h, { key: "edit", label: "Edit dinner", icon: pencil, onPress: press }),
    IconButton(h, { key: "more", label: "More", icon: ellipsis, onPress: press }),
  ];

  return Toolbar(h, { label: "Dinner actions", start, end });
};

const listDialog = (h: Html.H<Message>, open: boolean) =>
  Dialog(h, {
    id: "icon-button-dialog",
    open,
    onOpen: Message.OpenedDialog(),
    onClose: Message.ClosedDialog(),
    trigger: (part) => IconButton(h, { label: "List options", icon: ellipsis, part }),
    title: "Grocery list options",
    children: [h.p.style({ margin: "0" }).children("Share the list or clear what is ticked off.")],
    actions: (close) => [Button(h, { label: "Done", part: close })],
  });

const update = {
  PressedButton: (model: Model): Model => ({ ...model, presses: model.presses + 1 }),
  PressedArrow: (model: Model, step: number): Model => ({
    ...model,
    presses: model.presses + 1,
    week: Math.min(Math.max(model.week + step, 0), weeks.length - 1),
  }),
};

/** One icon button, the arrows around a week, or the button that opens a dialog. */
export const LibraryIconButtonExample = Html.component({
  name: "LibraryIconButtonExample",
  props: Schema.Struct({
    label: Schema.String,
    icon: Schema.String,
    variant: Schema.Literals(["primary", "secondary", "quiet", "danger"]),
    disabled: Schema.optional(Schema.Boolean),
    keepFocusWhenDisabled: Schema.optional(Schema.Boolean),
    pending: Schema.optional(Schema.Boolean),
    kind: Schema.optional(Schema.Literals(["week", "dialog"])),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedButton: ($) => $.evolve(update.PressedButton($.model)),
    PressedArrow: ($, { step }) => $.evolve(update.PressedArrow($.model, step)),
    OpenedDialog: ($) => $.evolve({ open: true }),
    ClosedDialog: ($) => $.evolve({ open: false }),
  },
  view: (h, { presses, week, open }) => {
    const { label, variant, disabled, keepFocusWhenDisabled, pending, kind, narrow } = h.props;

    const single = () =>
      h.div.class(narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
        h.div.children(
          IconButton(h, {
            label,
            variant,
            disabled,
            keepFocusWhenDisabled,
            pending,
            icon: iconGlyphs.get(h.props.icon) ?? ellipsis,
            onPress: Message.PressedButton(),
          }),
        ),
      );

    const example = () => {
      switch (kind) {
        case "week":
          return narrowWeek(h, week);
        case "dialog":
          return h.div.class("fd-showcase-row__examples").children(listDialog(h, open));
        case undefined:
          return single();
      }
    };

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(example(), h.output(`Presses: ${presses}`));
  },
});

const more = { label: "More", icon: "ellipsis", variant: "secondary" as const };

/** Icon button props for the workbench, the story and tests. */
export const iconButtonExamples = {
  secondary: { props: more },
  primary: { props: { label: "Add dinner", icon: "plus", variant: "primary" } },
  quiet: { props: { label: "Close", icon: "x", variant: "quiet" } },
  danger: { props: { label: "Delete chore", icon: "trash-2", variant: "danger" } },
  disabled: { props: { ...more, disabled: true } },
  focusableDisabled: { props: { ...more, disabled: true, keepFocusWhenDisabled: true } },
  pending: { props: { label: "Saving dinner", icon: "plus", variant: "primary", pending: true } },
  week: { props: { ...more, kind: "week" } },
  dialog: { props: { ...more, kind: "dialog" } },
  longLabel: {
    props: {
      ...more,
      label: "More options for Supercalifragilisticexpialidocioushousehold",
      narrow: true,
    },
  },
} as const;

/** Icon button states as cases. */
export const IconButtonCases = Case.make(LibraryIconButtonExample, iconButtonExamples);

/** Every variant and state of Icon button, for the library overview. */
export const IconButtonShowcase = Html.component({
  name: "IconButtonShowcase",
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedButton: ($) => $.evolve(update.PressedButton($.model)),
    PressedArrow: ($, { step }) => $.evolve(update.PressedArrow($.model, step)),
    OpenedDialog: ($) => $.evolve({ open: true }),
    ClosedDialog: ($) => $.evolve({ open: false }),
  },
  view: (h, { presses, week, open }) => {
    const press = Message.PressedButton();
    const icons = { primary: plus, secondary: ellipsis, quiet: x, danger: trash2 };

    const names = {
      primary: "Add chore",
      secondary: "More chore actions",
      quiet: "Dismiss reminder",
      danger: "Delete list",
    };

    const each = (state: {
      readonly disabled?: boolean;
      readonly pending?: boolean;
      readonly keepFocusWhenDisabled?: boolean;
    }) =>
      buttonVariants.map((variant) =>
        IconButton(h, {
          key: variant,
          label: names[variant],
          icon: icons[variant],
          variant,
          onPress: press,
          ...state,
        }),
      );

    return h.div
      .class("fd-showcase")
      .children(
        ShowcaseRow(h, "Variants", ...each({})),
        ShowcaseRow(h, "Disabled", ...each({ disabled: true })),
        ShowcaseRow(
          h,
          "Disabled but focusable",
          ...each({ disabled: true, keepFocusWhenDisabled: true }),
        ),
        ShowcaseRow(h, "Pending", ...each({ pending: true })),
        ShowcaseRow(h, "Next to buttons", dinnerToolbar(h, press)),
        ShowcaseRow(h, "Around a date in 320px", narrowWeek(h, week)),
        ShowcaseRow(h, "Opens a dialog", listDialog(h, open)),
        h.output(`Presses: ${presses}`),
      );
  },
});

/** Icon button's entry in the library overview. */
export const showcase: Showcase = {
  group: "Actions",
  name: "Icon button",
  component: IconButtonShowcase,
};
