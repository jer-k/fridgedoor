import { Schema } from "effect";
import { UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { Checkbox } from "../../../src/components/ui/checkbox.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { info } from "../../../src/components/ui/icons/info.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { Menu } from "../../../src/components/ui/menu.ts";
import { Popover, type PopoverOptions } from "../../../src/components/ui/popover.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { Switch } from "../../../src/components/ui/switch.ts";
import type { Showcase } from "./showcase.ts";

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
  "menu",
  "rows",
] as const;

const Kind = Schema.Literals([...popoverKinds, "sheet"]);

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
  h.p.key(content).class("m-0").attr("dir", "auto").children(content);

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
      .class("flex min-w-0 items-center gap-3 [&>:first-child]:flex-1")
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
        "box-border flex w-full max-w-80 justify-end",
      );
    case "icon":
      return one(
        Popover(h, {
          id,
          open: state.open === id,
          onOpen: Message.OpenedPopover({ id }),
          onClose: Message.ClosedPopover(),
          title: "Allergies",
          trigger: (part) =>
            Button(h, { iconOnly: true, label: "About allergies", icon: info, part }),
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
        "w-full max-w-80",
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
    const output = h.output.class("wrap-anywhere").children(`Sent: ${state.sent.join(", ")}`);
    const each = (name: Kind) => draw(h, state, name);

    return kind === undefined
      ? h.div
          .class("mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6")
          .children(
            h.div
              .class(
                "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] items-start gap-5",
              )
              .children(
                ...popoverKinds.map((name) =>
                  h.article
                    .key(name)
                    .class(
                      "grid min-w-0 grid-cols-1 content-start gap-3 rounded-card border border-line bg-surface p-card-padding",
                    )
                    .children(
                      h.p
                        .class("m-0 font-sans text-body font-semibold text-ink")
                        .children(popoverLabels[name]),
                      each(name),
                    ),
                ),
              ),
            output,
          )
      : h.div
          .class("box-border grid w-full min-w-0 grid-cols-1 gap-5 p-4")
          .children(h.div.class("min-w-0").children(each(kind)), output);
  },
});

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

export const popoverLabels: Record<(typeof popoverKinds)[number], string> = {
  text: "Text",
  people: "Checkboxes",
  switch: "Switch",
  long: "Long content",
  title: "Long title",
  edge: "End aligned",
  icon: "Icon trigger",
  dialog: "Inside a dialog",
  menu: "With a menu",
  rows: "Repeated in a list",
};

export const PopoverCases = Case.make(PopoverExample, popoverExamples);

export const showcase: Showcase = { group: "Overlays", name: "Popover", component: PopoverExample };
