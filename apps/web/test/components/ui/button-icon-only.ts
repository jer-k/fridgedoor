import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Menu } from "../../../src/components/ui/menu.ts";
import { chevronDown } from "../../../src/components/ui/icons/chevron-down.ts";
import { chevronLeft } from "../../../src/components/ui/icons/chevron-left.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { chevronUp } from "../../../src/components/ui/icons/chevron-up.ts";
import { ellipsis } from "../../../src/components/ui/icons/ellipsis.ts";
import { pencil } from "../../../src/components/ui/icons/pencil.ts";
import { iconGlyphs } from "./icons.ts";

const Message = UiSchema.TaggedEnum({
  PressedButton: {},
  PressedArrow: { step: Schema.Int },
  OpenedDialog: {},
  ClosedDialog: {},
  OpenedByMessage: {},
  ClosedByMessage: {},
  ToggledDetails: {},
  ToggledLock: {},
  OpenedMenu: {},
  ClosedMenu: {},
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  presses: Schema.Int,
  week: Schema.Int,
  open: Schema.Boolean,
  byMessage: Schema.Boolean,
  expanded: Schema.Boolean,
  locked: Schema.Boolean,
  menu: Schema.Boolean,
});

type Model = typeof model.Type;

const init = (): Model => ({
  presses: 0,
  week: 1,
  open: false,
  byMessage: false,
  expanded: false,
  locked: false,
  menu: false,
});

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
      Button(h, {
        iconOnly: true,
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
      Button(h, {
        iconOnly: true,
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

const listDialog = (h: Html.H<Message>, open: boolean) =>
  Dialog(h, {
    id: "icon-button-dialog",
    open,
    onOpen: Message.OpenedDialog(),
    onClose: Message.ClosedDialog(),
    trigger: (part) => Button(h, { iconOnly: true, label: "List options", icon: ellipsis, part }),
    title: "Grocery list options",
    children: [h.p.style({ margin: "0" }).children("Share the list or clear what is ticked off.")],
    actions: (close) => [Button(h, { label: "Done", part: close })],
  });

/** A dialog and a menu trigger. F2 on the first turns both off, as does a button in its dialog. */
const lockableDialog = (
  h: Html.H<Message>,
  options: {
    readonly open: boolean;
    readonly menu: boolean;
    readonly disabled: boolean;
    readonly keepFocusWhenDisabled: boolean | undefined;
  },
) => {
  const { disabled, keepFocusWhenDisabled, menu, open } = options;

  return h.div
    .class("fd-showcase-row")
    .on("keydown", ({ key }) => (key === "F2" ? Message.ToggledLock() : undefined))
    .children(
      Dialog(h, {
        id: "icon-button-lockable",
        open,
        onOpen: Message.OpenedDialog(),
        onClose: Message.ClosedDialog(),
        trigger: (part) =>
          Button(h, {
            iconOnly: true,
            label: "List options",
            icon: ellipsis,
            disabled,
            keepFocusWhenDisabled,
            part,
          }),
        title: "Grocery list options",
        children: [
          h.div.children(
            Button(h, { label: "Turn off list options", onPress: Message.ToggledLock() }),
          ),
        ],
        actions: (close) => [Button(h, { label: "Done", part: close })],
      }),
      Menu(h, {
        id: "icon-button-lockable-menu",
        open: menu,
        onOpen: Message.OpenedMenu(),
        onClose: Message.ClosedMenu(),
        trigger: (part) =>
          Button(h, {
            iconOnly: true,
            label: "List actions",
            icon: pencil,
            disabled,
            keepFocusWhenDisabled,
            part,
          }),
        items: [{ key: "clear", label: "Clear ticked", onPress: Message.PressedButton() }],
      }),
    );
};

const messageDialog = (h: Html.H<Message>, open: boolean) =>
  Dialog(h, {
    id: "icon-button-rename",
    open,
    onClose: Message.ClosedByMessage(),
    title: "Rename",
    children: [h.p.style({ margin: "0" }).children("A press sent the message that opened this.")],
    actions: (close) => [Button(h, { label: "Done", variant: "primary", part: close })],
  });

const disclosure = (h: Html.H<Message>, expanded: boolean) => {
  const panel = h.id("details");

  return h.div.children(
    Button(h, {
      iconOnly: true,
      label: "Recipe details",
      icon: expanded ? chevronUp : chevronDown,
      variant: "quiet",
      expanded,
      controls: expanded ? panel : undefined,
      onPress: Message.ToggledDetails(),
    }),
    expanded && h.p.id(panel).style({ margin: "0" }).children("Serves four. Ready in an hour."),
  );
};

const update = {
  PressedButton: (model: Model): Model => ({ ...model, presses: model.presses + 1 }),
  PressedArrow: (model: Model, step: number): Model => ({
    ...model,
    presses: model.presses + 1,
    week: Math.min(Math.max(model.week + step, 0), weeks.length - 1),
  }),
};

/** One icon button, the arrows around a week, or the button that opens a dialog. */
export const ButtonIconOnlyExample = Html.component({
  name: "ButtonIconOnlyExample",
  props: Schema.Struct({
    label: Schema.String,
    icon: Schema.String,
    variant: Schema.Literals(["primary", "secondary", "quiet", "danger"]),
    size: Schema.optional(Schema.Literals(["standard", "compact"])),
    disabled: Schema.optional(Schema.Boolean),
    keepFocusWhenDisabled: Schema.optional(Schema.Boolean),
    pending: Schema.optional(Schema.Boolean),
    opensDialog: Schema.optional(Schema.Boolean),
    kind: Schema.optional(Schema.Literals(["week", "dialog", "disclosure", "lockable"])),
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
    OpenedByMessage: ($) => $.evolve({ byMessage: true }),
    ClosedByMessage: ($) => $.evolve({ byMessage: false }),
    ToggledDetails: ($) => $.evolve({ expanded: !$.model.expanded }),
    ToggledLock: ($) => $.evolve({ locked: !$.model.locked }),
    OpenedMenu: ($) => $.evolve({ menu: true }),
    ClosedMenu: ($) => $.evolve({ menu: false }),
  },
  view: (h, { presses, week, open, byMessage, expanded, locked, menu }) => {
    const { label, variant, disabled, keepFocusWhenDisabled, pending, kind, narrow } = h.props;
    const { opensDialog } = h.props;

    const single = () =>
      h.div.class(narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
        h.div.children(
          Button(h, {
            iconOnly: true,
            label,
            variant,
            size: h.props.size,
            disabled,
            keepFocusWhenDisabled,
            pending,
            opensDialog,
            icon: iconGlyphs.get(h.props.icon) ?? ellipsis,
            onPress: opensDialog === true ? Message.OpenedByMessage() : Message.PressedButton(),
          }),
        ),
      );

    const example = () => {
      switch (kind) {
        case "week":
          return narrowWeek(h, week);
        case "dialog":
          return h.div.class("fd-showcase-row__examples").children(listDialog(h, open));
        case "disclosure":
          return disclosure(h, expanded);
        case "lockable":
          return lockableDialog(h, {
            open,
            menu,
            disabled: disabled === true || locked,
            keepFocusWhenDisabled,
          });
        case undefined:
          return single();
      }
    };

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        example(),
        opensDialog === true && messageDialog(h, byMessage),
        h.output(`Presses: ${presses}`),
      );
  },
});

const more = { label: "More", icon: "ellipsis", variant: "secondary" as const };

export const buttonIconOnlyExamples = {
  secondary: { props: more },
  compact: { props: { ...more, size: "compact" } },
  primary: { props: { label: "Add dinner", icon: "plus", variant: "primary" } },
  quiet: { props: { label: "Close", icon: "x", variant: "quiet" } },
  danger: { props: { label: "Delete chore", icon: "trash-2", variant: "danger" } },
  disabled: { props: { ...more, disabled: true } },
  focusableDisabled: { props: { ...more, disabled: true, keepFocusWhenDisabled: true } },
  pending: { props: { label: "Saving dinner", icon: "plus", variant: "primary", pending: true } },
  week: { props: { ...more, kind: "week" } },
  dialog: { props: { ...more, kind: "dialog" } },
  lockable: { props: { ...more, kind: "lockable", keepFocusWhenDisabled: true } },
  lockedTrigger: {
    props: { ...more, kind: "lockable", disabled: true, keepFocusWhenDisabled: true },
  },
  nativeTrigger: { props: { ...more, kind: "lockable", disabled: true } },
  opensDialog: {
    props: { label: "Rename", icon: "pencil", variant: "secondary", opensDialog: true },
  },
  disclosure: { props: { ...more, kind: "disclosure" } },
  longLabel: {
    props: {
      ...more,
      label: "More options for Supercalifragilisticexpialidocioushousehold",
      narrow: true,
    },
  },
} as const;

export const ButtonIconOnlyCases = Case.make(ButtonIconOnlyExample, buttonIconOnlyExamples);
