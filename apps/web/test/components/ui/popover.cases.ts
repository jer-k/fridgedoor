import { Schema } from "effect";
import { UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { Checkbox } from "../../../src/components/ui/checkbox.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { IconButton } from "../../../src/components/ui/icon-button.ts";
import { info } from "../../../src/components/ui/icons/info.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { Menu } from "../../../src/components/ui/menu.ts";
import { Popover, type PopoverOptions } from "../../../src/components/ui/popover.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./popover.cases.css";

/** Every popover the showcase can draw. */
export const popoverKinds = [
  "text",
  "people",
  "switch",
  "long",
  "title",
  "edge",
  "icon",
  "dialog",
  "sheet",
  "menu",
  "rows",
] as const;

const Kind = Schema.Literals(popoverKinds);

type Kind = typeof Kind.Type;

const Message = UiSchema.TaggedEnum({
  OpenedPopover: { id: Schema.String },
  ClosedPopover: {},
  ToggledPerson: { id: Schema.String },
  ToggledReminders: { on: Schema.Boolean },
  OpenedMenu: {},
  ClosedMenu: {},
  PickedAction: {},
  RemovedRow: { id: Schema.String },
  OpenedDialog: {},
  ClosedDialog: {},
  OpenedSheet: {},
  ClosedSheet: {},
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  open: Schema.NullOr(Schema.String),
  sent: Schema.Array(Schema.String),
  hidden: Schema.Array(Schema.String),
  removed: Schema.Array(Schema.String),
  reminders: Schema.Boolean,
  menu: Schema.Boolean,
  dialog: Schema.Boolean,
  sheet: Schema.Boolean,
});

type Model = typeof model.Type;

const init = (): Model => ({
  open: null,
  sent: [],
  hidden: [],
  removed: [],
  reminders: true,
  menu: false,
  dialog: false,
  sheet: false,
});

const people = [
  { id: "kit", name: "Kit", color: "#2e7d6b" },
  { id: "sam", name: "Sam", color: "#b4532a" },
  { id: "ana", name: "Ana Lucía Fernández-Oyelaran", color: "#6b4ea0" },
  { id: "jo", name: "Jo", color: "#3a6ea5" },
];

const chores = [
  { id: "cat", title: "Feed the cat", detail: "Kit · Morning" },
  { id: "table", title: "Set the table", detail: "Sam · Evening" },
  { id: "bins", title: "Take the bins to the kerb", detail: "Wednesday night" },
];

const paragraphs = [
  "The green bin goes out on Wednesdays, and the blue one every second week.",
  "Glass goes in the crate by the back door, never in the blue bin.",
  "Flatten cardboard boxes and tie the big ones with the twine in the drawer.",
  "Food scraps go in the caddy under the sink, then into the green bin.",
  "Batteries and light bulbs go to the shop, not in any bin.",
  "If the truck misses us, ring the council before noon on Thursday.",
  "Bring the bins back in by Thursday evening.",
  "Hose out the green bin on the first Saturday of the month.",
  "Old paint goes to the depot on Mill Road.",
  "Garden waste is collected in spring and autumn only.",
];

const text = <M>(h: Html.H<M>, content: string) =>
  h.p.key(content).class("fd-popover-text").attr("dir", "auto").children(content);

type Options = PopoverOptions<Message, never, never>;

const popover = (
  h: Html.H<Message>,
  state: Model,
  id: string,
  title: string,
  label: string,
  children: Options["children"],
  align?: "end",
) =>
  Popover(h, {
    id,
    open: state.open === id,
    onOpen: Message.OpenedPopover({ id }),
    onClose: Message.ClosedPopover(),
    title,
    align,
    trigger: (part) => Button(h, { label, part }),
    children,
  });

const peopleChoices = (h: Html.H<Message>, state: Model, group: string) =>
  people.map((person) =>
    h.div
      .key(`${group}-${person.id}`)
      .class("fd-popover-person")
      .children(
        Field(h, {
          key: `${group}-${person.id}`,
          label: person.name,
          kind: "checkbox",
          control: (field) =>
            Checkbox(h, {
              field,
              checked: !state.hidden.includes(person.id),
              onToggle: () => Message.ToggledPerson({ id: person.id }),
            }),
        }),
        Avatar(h, { name: person.name, color: person.color, size: "small", decorative: true }),
      ),
  );

const reminders = (h: Html.H<Message>, state: Model, key: string) =>
  Field(h, {
    key,
    label: "Remind me",
    hint: "An alert on the kitchen display.",
    kind: "switch",
    control: (field) =>
      Switch(h, {
        field,
        checked: state.reminders,
        onToggle: (on) => Message.ToggledReminders({ on }),
      }),
  });

const who = (h: Html.H<Message>, state: Model, id: string) =>
  popover(h, state, id, "Who’s shown", "Who’s shown", peopleChoices(h, state, id));

const draw = (h: Html.H<Message>, state: Model, kind: Kind) => {
  const id = `popover-${kind}`;

  const one = (child: View.Input<Message, never>, frame = "contents") =>
    h.div.key(kind).class(frame).children(child);

  switch (kind) {
    case "text":
      return one(
        popover(h, state, id, "Bin day", "About bin day", [
          text(h, "The green bin goes out on Wednesday night."),
        ]),
      );
    case "people":
      return one(who(h, state, id));
    case "switch":
      return one(
        popover(h, state, id, "Reminders", "Reminder settings", [
          reminders(h, state, "popover-remind"),
        ]),
      );
    case "long":
      return one(
        popover(
          h,
          state,
          id,
          "House rules for bins",
          "Bin rules",
          paragraphs.map((paragraph) => text(h, paragraph)),
        ),
      );
    case "title":
      return one(
        popover(
          h,
          state,
          id,
          "Everything to remember before the grandparents arrive for the long weekend",
          "Long title",
          [text(h, "Donaudampfschifffahrtsgesellschaftskapitänskajütenschlüssel")],
        ),
      );
    case "edge":
      return one(
        popover(
          h,
          state,
          id,
          "Lined up with the end",
          "At the edge",
          [text(h, "This panel grows toward the start.")],
          "end",
        ),
        "fd-popover-edge",
      );
    case "icon":
      return one(
        Popover(h, {
          id,
          open: state.open === id,
          onOpen: Message.OpenedPopover({ id }),
          onClose: Message.ClosedPopover(),
          title: "Allergies",
          trigger: (part) => IconButton(h, { label: "About allergies", icon: info, part }),
          children: [text(h, "Sam can’t have peanuts or sesame.")],
        }),
      );
    case "dialog":
      return one(
        Dialog(h, {
          id: "popover-host-dialog",
          open: state.dialog,
          onOpen: Message.OpenedDialog(),
          onClose: Message.ClosedDialog(),
          title: "Calendar view",
          trigger: (part) => Button(h, { label: "Calendar view", part }),
          children: [
            text(h, "Choose what the kitchen calendar draws."),
            who(h, state, id),
            ...paragraphs.map((paragraph) => text(h, paragraph)),
            popover(h, state, `${id}-low`, "Low in the dialog", "Check at the bottom", [
              reminders(h, state, "popover-dialog-remind"),
              text(h, "Opened from the end of a scrolled dialog."),
            ]),
          ],
          actions: (close) => [Button(h, { label: "Done", part: close })],
        }),
      );
    case "sheet":
      return one(
        Sheet(h, {
          id: "popover-host-sheet",
          open: state.sheet,
          onOpen: Message.OpenedSheet(),
          onClose: Message.ClosedSheet(),
          title: "Week filters",
          trigger: (part) => Button(h, { label: "Week filters", part }),
          children: [
            text(h, "Choose whose week to read."),
            who(h, state, id),
            popover(
              h,
              state,
              `${id}-long`,
              "House rules for bins",
              "Sheet bin rules",
              paragraphs.map((paragraph) => text(h, paragraph)),
            ),
          ],
          actions: (close) => [Button(h, { label: "Done", part: close })],
        }),
      );
    case "menu":
      return one(
        popover(h, state, id, "Chore options", "Options", [
          reminders(h, state, "popover-menu-remind"),
          Menu(h, {
            id: "popover-inner-menu",
            open: state.menu,
            onOpen: Message.OpenedMenu(),
            onClose: Message.ClosedMenu(),
            trigger: (part) => Button(h, { label: "More actions", part }),
            items: [
              { key: "skip", label: "Skip today", onPress: Message.PickedAction() },
              { key: "copy", label: "Duplicate", onPress: Message.PickedAction() },
            ],
          }),
        ]),
      );
    case "rows":
      return one(
        List(h, {
          label: "Popover chores",
          children: chores.flatMap((chore) =>
            state.removed.includes(chore.id)
              ? []
              : ListRow(h, {
                  key: chore.id,
                  title: chore.title,
                  detail: chore.detail,
                  trailing: popover(
                    h,
                    state,
                    `${id}-${chore.id}`,
                    chore.title,
                    `About ${chore.title.toLowerCase()}`,
                    [Button(h, { label: "Remove", onPress: Message.RemovedRow({ id: chore.id }) })],
                    "end",
                  ),
                }),
          ),
        }),
        "fd-popover-frame",
      );
  }
};

/** The popovers of one kind, or every kind when no `kind` is given. */
export const PopoverExample = Html.component({
  name: "PopoverExample",
  props: Schema.Struct({ kind: Schema.optional(Kind) }),
  model,
  message: Message,
}).make({
  init,
  update: {
    OpenedPopover: ($, { id }) => $.evolve({ open: id, sent: [...$.model.sent, "opened"] }),
    ClosedPopover: ($) => $.evolve({ open: null, sent: [...$.model.sent, "closed"] }),
    ToggledPerson: ($, { id }) =>
      $.evolve({
        hidden: $.model.hidden.includes(id)
          ? $.model.hidden.filter((other) => other !== id)
          : [...$.model.hidden, id],
      }),
    ToggledReminders: ($, { on }) => $.evolve({ reminders: on }),
    OpenedMenu: ($) => $.evolve({ menu: true }),
    ClosedMenu: ($) => $.evolve({ menu: false }),
    PickedAction: ($) => $.evolve({ sent: [...$.model.sent, "picked"] }),
    RemovedRow: ($, { id }) => $.evolve({ removed: [...$.model.removed, id], open: null }),
    OpenedDialog: ($) => $.evolve({ dialog: true }),
    ClosedDialog: ($) => $.evolve({ dialog: false }),
    OpenedSheet: ($) => $.evolve({ sheet: true }),
    ClosedSheet: ($) => $.evolve({ sheet: false }),
  },
  view: (h, state) => {
    const { kind } = h.props;
    const output = h.output.class("fd-popover-output").children(`Sent: ${state.sent.join(", ")}`);
    const each = (name: Kind) => draw(h, state, name);

    return kind === undefined
      ? h.div
          .class("fd-showcase")
          .children(
            ShowcaseRow(h, "Reading and settings", each("text"), each("people"), each("switch")),
            ShowcaseRow(h, "Long content and titles", each("long"), each("title")),
            ShowcaseRow(h, "Aligned to the end", each("edge")),
            ShowcaseRow(h, "From an icon button", each("icon")),
            ShowcaseRow(h, "In overlays", each("dialog"), each("sheet"), each("menu")),
            ShowcaseRow(h, "In a list", each("rows")),
            output,
          )
      : h.div
          .class("fd-showcase")
          .style({ padding: "1rem" })
          .children(h.div.class("fd-showcase-row__examples").children(each(kind)), output);
  },
});

/** Popover props for the workbench, the story and tests. */
export const popoverExamples = {
  text: { props: { kind: "text" } },
  people: { props: { kind: "people" } },
  switch: { props: { kind: "switch" } },
  long: { props: { kind: "long" } },
  title: { props: { kind: "title" } },
  edge: { props: { kind: "edge" } },
  icon: { props: { kind: "icon" } },
  dialog: { props: { kind: "dialog" } },
  sheet: { props: { kind: "sheet" } },
  menu: { props: { kind: "menu" } },
  rows: { props: { kind: "rows" } },
} as const;

/** Popover states as cases. */
export const PopoverCases = Case.make(PopoverExample, popoverExamples);

/** Popover's entry in the library overview. */
export const showcase: Showcase = { group: "Overlays", name: "Popover", component: PopoverExample };
