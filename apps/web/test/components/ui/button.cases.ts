import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DialogTrigger, Form } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { Button, buttonVariants, pressWithId } from "../../../src/components/ui/button.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { ellipsis } from "../../../src/components/ui/icons/ellipsis.ts";
import { externalLink } from "../../../src/components/ui/icons/external-link.ts";
import { pencil } from "../../../src/components/ui/icons/pencil.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { trash2 } from "../../../src/components/ui/icons/trash-2.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Menu } from "../../../src/components/ui/menu.ts";
import { Popover } from "../../../src/components/ui/popover.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { Row } from "../../../src/components/ui/row.ts";
import { iconGlyphs } from "./icons.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

export { ButtonIconOnlyCases } from "./button-icon-only.ts";

const Message = UiSchema.TaggedEnum({
  PressedButton: {},
  OpenedDialog: {},
  ClosedDialog: {},
  OpenedByMessage: { id: Schema.optional(Schema.String) },
  ClosedByMessage: {},
});

const model = Schema.Struct({
  presses: Schema.Int,
  open: Schema.Boolean,
  byMessage: Schema.Boolean,
  draftId: Schema.NullOr(Schema.String),
});

const init = () => ({ presses: 0, open: false, byMessage: false, draftId: null });

const tasksHref = "#button-tasks";

const dialogExample = <M>(
  h: Html.H<M>,
  options: {
    readonly open: boolean;
    readonly onOpen: M;
    readonly onClose: M;
    readonly iconOnly?: boolean | undefined;
  },
) =>
  Dialog(h, {
    id: "button-settings",
    open: options.open,
    onOpen: options.onOpen,
    onClose: options.onClose,
    trigger: (part) =>
      options.iconOnly === true
        ? Button(h, { iconOnly: true, icon: ellipsis, label: "Open settings", part })
        : Button(h, { label: "Open settings", part }),
    title: "Settings",
    children: [h.p.class("m-0").children("A button can open a dialog and close it again.")],
    actions: (close) => [Button(h, { label: "Close", variant: "primary", part: close })],
  });

/** A dialog that a message opens, so it has no trigger of its own. */
const messageDialog = <M>(
  h: Html.H<M>,
  options: { readonly open: boolean; readonly onClose: M; readonly draftId?: string | null },
) =>
  Dialog(h, {
    id: "button-rename",
    open: options.open,
    onClose: options.onClose,
    title: options.draftId ? "New draft" : "Rename",
    children: [
      h.p
        .class("m-0")
        .children(
          options.draftId
            ? `Draft ${options.draftId.slice(0, 8)} is ready to edit.`
            : "A press sent the message that opened this.",
        ),
    ],
    actions: (close) => [Button(h, { label: "Done", variant: "primary", part: close })],
  });

export const ButtonExample = Html.component({
  name: "ButtonExample",
  props: Schema.Struct({
    label: Schema.optional(Schema.String),
    variant: Schema.optional(Schema.Literals(["primary", "secondary", "quiet", "danger"])),
    size: Schema.optional(Schema.Literals(["standard", "compact"])),
    icon: Schema.optional(Schema.String),
    iconOnly: Schema.optional(Schema.Boolean),
    trailingIcon: Schema.optional(Schema.String),
    accessibleLabel: Schema.optional(Schema.String),
    href: Schema.optional(Schema.String),
    newTab: Schema.optional(Schema.Boolean),
    disabled: Schema.optional(Schema.Boolean),
    keepFocusWhenDisabled: Schema.optional(Schema.Boolean),
    pending: Schema.optional(Schema.Boolean),
    opensDialog: Schema.optional(Schema.Boolean),
    kitTrigger: Schema.optional(Schema.Boolean),
    newDraft: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    PressedButton: ($) => $.evolve({ presses: $.model.presses + 1 }),
    OpenedDialog: ($) => $.evolve({ open: true }),
    ClosedDialog: ($) => $.evolve({ open: false }),
    OpenedByMessage: ($, { id }) => $.evolve({ byMessage: true, draftId: id ?? null }),
    ClosedByMessage: ($) => $.evolve({ byMessage: false }),
  },
  view: (h, state) => {
    if (h.props.gallery === true) return buttonGallery(h, state);

    const { presses, open, byMessage, draftId } = state;

    const {
      label = "Save",
      variant = "secondary",
      accessibleLabel,
      disabled,
      href,
      iconOnly,
      newTab,
      pending,
      opensDialog,
      size,
    } = h.props;

    const icon = iconGlyphs.get(h.props.icon ?? "");
    const trailingIcon = iconGlyphs.get(h.props.trailingIcon ?? "");
    const onPress = opensDialog === true ? Message.OpenedByMessage({}) : Message.PressedButton();

    const example = () => {
      if (h.props.newDraft === true)
        return Button(h, {
          label: "New draft",
          disabled,
          variant,
          part: pressWithId((id) => Message.OpenedByMessage({ id })),
          opensDialog: true,
          controls: "button-rename",
        });

      if (h.props.kitTrigger === true)
        return dialogExample(h, {
          open,
          onOpen: Message.OpenedDialog(),
          onClose: Message.ClosedDialog(),
          iconOnly,
        });

      if (href !== undefined)
        return Button(h, {
          href,
          newTab,
          label,
          variant: variant === "danger" ? "secondary" : variant,
          size,
          accessibleLabel,
          icon,
          trailingIcon,
        });

      if (iconOnly === true)
        return Button(h, {
          iconOnly: true,
          label,
          variant,
          size,
          icon: icon ?? ellipsis,
          disabled,
          keepFocusWhenDisabled: h.props.keepFocusWhenDisabled,
          pending,
          opensDialog,
          onPress,
        });

      return Button(h, {
        label,
        variant,
        size,
        accessibleLabel,
        disabled,
        pending,
        opensDialog,
        icon,
        trailingIcon,
        onPress,
      });
    };

    return h.div
      .class("fd-showcase p-4")
      .children(
        h.div
          .class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row")
          .children(h.div.children(example())),
        (opensDialog === true || h.props.newDraft === true) &&
          messageDialog(h, { open: byMessage, onClose: Message.ClosedByMessage(), draftId }),
        h.output(draftId === null ? `Presses: ${presses}` : `Draft: ${draftId.slice(0, 8)}`),
      );
  },
});

const plain = { label: "Save", variant: "secondary" as const };

const tasksLink = { label: "Open tasks", href: tasksHref, variant: "secondary" as const };

export const buttonExamples = {
  gallery: { props: { gallery: true } },
  primary: { props: { label: "Save", variant: "primary" } },
  secondary: { props: plain },
  quiet: { props: { label: "Cancel", variant: "quiet" } },
  danger: { props: { label: "Delete", variant: "danger", icon: "trash-2" } },
  icons: {
    props: { label: "Add dinner", variant: "primary", icon: "plus", trailingIcon: "chevron-right" },
  },
  compact: { props: { ...plain, size: "compact", icon: "plus" } },
  iconOnly: { props: { iconOnly: true, label: "More", icon: "ellipsis" } },
  link: { props: tasksLink },
  linkRepeated: { props: { ...tasksLink, label: "Open", accessibleLabel: "Open Tacos" } },
  linkNewTab: {
    props: {
      ...tasksLink,
      label: "Weather data",
      newTab: true,
      trailingIcon: "external-link",
    },
  },
  repeated: { props: { label: "Edit", variant: "secondary", accessibleLabel: "Edit Tacos" } },
  disabled: { props: { ...plain, disabled: true } },
  pending: { props: { label: "Save dinner", variant: "primary", pending: true } },
  dialog: { props: { ...plain, kitTrigger: true } },
  iconDialog: { props: { ...plain, kitTrigger: true, iconOnly: true } },
  newDraft: { props: { ...plain, newDraft: true } },
  disabledDraft: { props: { ...plain, newDraft: true, disabled: true } },
  opensDialog: { props: { label: "Rename", variant: "secondary", opensDialog: true } },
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

export const ButtonCases = Case.make(ButtonExample, buttonExamples);

const DisabledMessage = UiSchema.TaggedEnum({
  Typed: { value: Schema.String },
  Submitted: {},
  Reset: {},
  PressedSave: {},
  Acted: { what: Schema.String },
  Opened: { what: Schema.String },
  Closed: {},
});

/**
 * Disabled buttons where a press could still get through: in forms, under a
 * press that disables them, and as each kind of kit part.
 */
export const ButtonDisabledExample = Html.component({
  name: "ButtonDisabledExample",
  props: Schema.Struct({
    kind: Schema.Literals(["plainForm", "kitForm", "save", "parts"]),
    enabled: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({
    value: Schema.String,
    saving: Schema.Boolean,
    open: Schema.NullOr(Schema.String),
    log: Schema.Array(Schema.String),
  }),
  message: DisabledMessage,
}).make({
  init: () => ({ value: "Tacos", saving: false, open: null, log: [] }),
  update: {
    Typed: ($, { value }) => $.evolve({ value }),
    Submitted: ($) => $.evolve({ log: [...$.model.log, "submit"] }),
    Reset: ($) => $.evolve({ log: [...$.model.log, "reset"] }),
    PressedSave: ($) => $.evolve({ saving: true, log: [...$.model.log, "save"] }),
    Acted: ($, { what }) => $.evolve({ log: [...$.model.log, what] }),
    Opened: ($, { what }) => $.evolve({ open: what, log: [...$.model.log, `open ${what}`] }),
    Closed: ($) => $.evolve({ open: null, log: [...$.model.log, "close"] }),
  },
  view: (h, state) => {
    const disabled = h.props.enabled !== true;
    const output = h.output(`Log: ${state.log.join(", ")}`);
    const frame = h.div.class("fd-showcase p-4");

    const fields = [
      Field(h, {
        key: "name",
        label: "Dinner",
        control: (field) =>
          Input(h, {
            field,
            value: state.value,
            onInput: (value) => DisabledMessage.Typed({ value }),
          }),
      }),
      h.div
        .class("fd-showcase-row")
        .children(
          Button(h, { label: "Save", type: "submit", variant: "primary", disabled }),
          Button(h, { label: "Start over", type: "reset", disabled }),
        ),
    ];

    if (h.props.kind === "plainForm")
      return frame.children(
        h.form
          .on("submit", DisabledMessage.Submitted(), { preventDefault: true })
          .on("reset", DisabledMessage.Reset(), { preventDefault: true })
          .children(...fields),
        output,
      );

    if (h.props.kind === "kitForm")
      return frame.children(
        Form(h, {
          key: "form",
          onEmit: { Submitted: () => DisabledMessage.Submitted() },
          view: (form) =>
            form
              .root(h.form.on("reset", DisabledMessage.Reset(), { preventDefault: true }))
              .children(...fields),
        }),
        output,
      );

    if (h.props.kind === "save")
      return frame.children(
        h.div.class("fd-showcase-row").children(
          Button(h, {
            label: "Save dinner",
            variant: "primary",
            disabled: state.saving,
            onPress: DisabledMessage.PressedSave(),
          }),
          Button(h, { label: "Next", onPress: DisabledMessage.Acted({ what: "next" }) }),
        ),
        output,
      );

    const closed = DisabledMessage.Closed();
    const opened = (what: string) => DisabledMessage.Opened({ what });

    return frame.children(
      h.div.class("fd-showcase-row").children(
        Dialog(h, {
          id: "button-off-dialog",
          open: state.open === "dialog",
          onOpen: opened("dialog"),
          onClose: closed,
          trigger: (part) => Button(h, { label: "Dialog", disabled, part }),
          title: "Never shown while disabled",
          children: [],
          actions: (close) => [Button(h, { label: "Done", part: close })],
        }),
        Sheet(h, {
          id: "button-off-sheet",
          open: state.open === "sheet",
          onOpen: opened("sheet"),
          onClose: closed,
          trigger: (part) => Button(h, { label: "Sheet", disabled, part }),
          title: "Sheet",
          children: [],
        }),
        Menu(h, {
          id: "button-off-menu",
          open: state.open === "menu",
          onOpen: opened("menu"),
          onClose: closed,
          trigger: (part) => Button(h, { label: "Menu", disabled, part }),
          items: [{ key: "skip", label: "Skip", onPress: DisabledMessage.Acted({ what: "skip" }) }],
        }),
        Popover(h, {
          id: "button-off-popover",
          open: state.open === "popover",
          onOpen: opened("popover"),
          onClose: closed,
          trigger: (part) => Button(h, { label: "Popover", disabled, part }),
          title: "Popover",
          children: [],
        }),
        Button(h, {
          id: "button-off-elsewhere",
          label: "Elsewhere",
          disabled,
          part: (element) =>
            DialogTrigger(h, {
              element,
              props: { popupId: "button-off-elsewhere-dialog", open: state.open === "elsewhere" },
              onPress: opened("elsewhere"),
            }),
        }),
        Button(h, { label: "Closers", onPress: opened("closers") }),
      ),
      Dialog(h, {
        id: "button-off-closers",
        open: state.open === "closers",
        onClose: closed,
        title: "Closers",
        children: [],
        actions: (close) => [
          Button(h, { label: "Cancel", disabled, part: close }),
          Button(h, { label: "Leave", variant: "primary", part: close }),
        ],
      }),
      output,
    );
  },
});

export const buttonDisabledExamples = {
  plainForm: { props: { kind: "plainForm" } },
  kitForm: { props: { kind: "kitForm" } },
  enabledPlainForm: { props: { kind: "plainForm", enabled: true } },
  save: { props: { kind: "save" } },
  parts: { props: { kind: "parts" } },
  enabledParts: { props: { kind: "parts", enabled: true } },
} as const;

export const ButtonDisabledCases = Case.make(ButtonDisabledExample, buttonDisabledExamples);

const buttonGallery = (
  h: Html.H<typeof Message.Type>,
  { presses, open, byMessage }: typeof model.Type,
) => {
  const press = Message.PressedButton();

  const captions = { primary: "Save", secondary: "Edit", quiet: "Cancel", danger: "Delete" };

  const each = (state: { readonly disabled?: boolean; readonly pending?: boolean }) =>
    buttonVariants.map((variant) =>
      Button(h, { key: variant, label: captions[variant], variant, onPress: press, ...state }),
    );

  const compactActions = [
    Button(h, { label: "Compact", icon: plus, size: "compact", onPress: press }),
    Button(h, {
      label: "Open tasks",
      trailingIcon: chevronRight,
      href: tasksHref,
      size: "compact",
    }),
    Button(h, { iconOnly: true, label: "More", icon: ellipsis, size: "compact", onPress: press }),
  ];

  return h.div
    .class("fd-showcase mx-auto box-border w-full max-w-5xl p-4 text-body sm:p-6")
    .children(
      ShowcaseRow(h, "Variants", ...each({})),
      ShowcaseRow(
        h,
        "Sizes (compact on desktop only)",
        Button(h, { label: "Standard", size: "standard", onPress: press }),
        h.div.class("min-w-0 max-w-full").children(
          Row(h, {
            element: h.div.attrs({ role: "group", "aria-label": "Compact actions" }),
            children: compactActions,
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "With icons",
        Button(h, { label: "Add dinner", variant: "primary", icon: plus, onPress: press }),
        Button(h, { label: "Next week", trailingIcon: chevronRight, onPress: press }),
        Button(h, { label: "Remove", variant: "danger", icon: trash2, onPress: press }),
      ),
      ShowcaseRow(
        h,
        "Icon only",
        Button(h, {
          iconOnly: true,
          label: "Add chore",
          variant: "primary",
          icon: plus,
          onPress: press,
        }),
        Button(h, { iconOnly: true, label: "Edit dinner", icon: pencil, onPress: press }),
        Button(h, {
          iconOnly: true,
          label: "More actions",
          variant: "quiet",
          icon: ellipsis,
          onPress: press,
        }),
      ),
      ShowcaseRow(
        h,
        "Links",
        Button(h, { label: "See tasks", href: tasksHref, variant: "primary" }),
        Button(h, {
          label: "Open",
          href: tasksHref,
          accessibleLabel: "Open Tacos",
        }),
        Button(h, {
          label: "Weather data",
          href: "https://open-meteo.com/",
          variant: "quiet",
          trailingIcon: externalLink,
          newTab: true,
        }),
      ),
      ShowcaseRow(
        h,
        "Disabled",
        ...each({ disabled: true }),
        Button(h, { iconOnly: true, label: "More options", icon: ellipsis, disabled: true }),
      ),
      ShowcaseRow(
        h,
        "Pending",
        ...each({ pending: true }),
        Button(h, { iconOnly: true, label: "Adding dinner", icon: plus, pending: true }),
      ),
      ShowcaseRow(
        h,
        "Opens a dialog",
        dialogExample(h, {
          open,
          onOpen: Message.OpenedDialog(),
          onClose: Message.ClosedDialog(),
        }),
        Button(h, { label: "Rename", opensDialog: true, onPress: Message.OpenedByMessage({}) }),
        messageDialog(h, { open: byMessage, onClose: Message.ClosedByMessage() }),
      ),
      ShowcaseRow(
        h,
        "Short, long and unbroken labels",
        h.div.class("flex w-full max-w-80 flex-col items-start gap-3").children(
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
};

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
    OpenedByMessage: ($) => $.evolve({ byMessage: true }),
    ClosedByMessage: ($) => $.evolve({ byMessage: false }),
  },
  view: buttonGallery,
});

export const showcase: Showcase = { group: "Actions", name: "Button", component: ButtonShowcase };
