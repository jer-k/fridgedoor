import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { ellipsis } from "../../../src/components/ui/icons/ellipsis.ts";
import { pencil } from "../../../src/components/ui/icons/pencil.ts";
import { trash2 } from "../../../src/components/ui/icons/trash-2.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { Menu, type MenuOptions } from "../../../src/components/ui/menu.ts";
import type { Showcase } from "./showcase.ts";

/** Every menu the showcase can draw. */
export const menuKinds = [
  "plain",
  "icons",
  "danger",
  "disabled",
  "groups",
  "choices",
  "mixed",
  "choicePair",
  "twenty",
  "long",
  "edge",
  "rows",
  "dialog",
  "remove",
  "live",
] as const;

const Kind = Schema.Literals(menuKinds);

type Kind = typeof Kind.Type;

const Message = UiSchema.TaggedEnum({
  OpenedMenu: { id: Schema.String },
  ClosedMenu: {},
  PickedView: { name: Schema.String },
  PickedSort: { name: Schema.String },
  PickedAction: { name: Schema.String },
  DeletedChore: { id: Schema.String },
  RenamedChore: {},
  ClosedDialog: {},
  EditedName: { value: Schema.String },
  ChangedElsewhere: { change: Schema.String },
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  open: Schema.NullOr(Schema.String),
  sent: Schema.Array(Schema.String),
  removed: Schema.Array(Schema.String),
  dialog: Schema.Boolean,
  name: Schema.String,
  view: Schema.String,
  sort: Schema.String,
  changes: Schema.Array(Schema.String),
});

type Model = typeof model.Type;

const init = (): Model => ({
  open: null,
  sent: [],
  removed: [],
  dialog: false,
  name: "",
  view: "By person",
  sort: "Newest",
  changes: [],
});

const chores = [
  { id: "cat", title: "Feed the cat", detail: "Kit · Morning" },
  { id: "table", title: "Set the table", detail: "Sam · Evening" },
  { id: "bins", title: "Take the bins to the kerb", detail: "Wednesday night" },
];

type Items = MenuOptions<Message, never>["items"];

const act = (key: string, label: string) => ({
  key,
  label,
  onPress: Message.PickedAction({ name: label }),
});

const basics: Items = [act("edit", "Edit"), act("skip", "Skip today"), act("copy", "Duplicate")];

const views = (names: ReadonlyArray<string>) =>
  names.map((label) => ({ key: label, label, onPress: Message.PickedView({ name: label }) }));

const viewChoices = (state: Model): Items[number] => ({
  key: "view",
  title: "View",
  titleHidden: true,
  current: state.view,
  choices: views(["By person", "By time of day"]),
});

/** The menus whose items follow the model. */
const choiceItems: Record<"choices" | "mixed" | "choicePair", (state: Model) => Items> = {
  choices: (state) => [viewChoices(state), act("add", "Add view"), act("edit", "Edit view")],
  mixed: (state) => [
    { ...act("add", "Add view"), icon: pencil },
    {
      key: "view",
      title: "Show tasks",
      current: state.view,
      choices: views([
        "By person",
        "Everything the grown-ups still have to do before the weekend",
        "Donaudampfschifffahrtsgesellschaftskapitänskajüte",
      ]),
    },
    act("edit", "Edit view"),
  ],
  choicePair: (state) => [
    viewChoices(state),
    {
      key: "sort",
      title: "Sort",
      current: state.sort,
      choices: ["Newest", "Oldest"].map((label) => ({
        key: label,
        label,
        onPress: Message.PickedSort({ name: label }),
      })),
    },
  ],
};

const items: Record<
  Exclude<Kind, "rows" | "dialog" | "remove" | "live" | keyof typeof choiceItems>,
  Items
> = {
  plain: basics,
  icons: [
    { ...act("edit", "Edit"), icon: pencil },
    { ...act("plan", "Change day"), icon: calendar },
    act("skip", "Skip today"),
  ],
  danger: [act("edit", "Edit"), { ...act("delete", "Delete"), icon: trash2, tone: "danger" }],
  disabled: [
    act("edit", "Edit"),
    { ...act("skip", "Skip today"), disabled: true },
    act("copy", "Duplicate"),
  ],
  groups: [
    { key: "mark", title: "Mark as…", items: [act("done", "Done"), act("skipped", "Skipped")] },
    { key: "move", title: "Move to…", items: [act("kit", "Kit"), act("sam", "Sam")] },
  ],
  twenty: Array.from({ length: 20 }, (_, index) => act(`day-${index}`, `Move to day ${index + 1}`)),
  long: [
    act("long", "Move to the grown-ups’ list for the weekend after next"),
    act("word", "Donaudampfschifffahrtsgesellschaftskapitänskajüte"),
    act("short", "Edit"),
  ],
  edge: basics,
};

/** The window event that changes the "live" case, as news from another device would. */
export const menuChangeEvent = "menu-case-change";

/**
 * Passes each change on. A test sends them this way, since pressing anything
 * would close the open menu.
 */
const HearChanges = Mount.makeStream("HearChanges", {}, () =>
  Stream.callback<Message>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listeners = new AbortController();

        window.addEventListener(
          menuChangeEvent,
          (event) => {
            if (event instanceof CustomEvent)
              Queue.offerUnsafe(queue, Message.ChangedElsewhere({ change: String(event.detail) }));
          },
          { signal: listeners.signal },
        );

        return listeners;
      }),
      (listeners) => Effect.sync(() => listeners.abort()),
    ),
  ),
);

/** A chore's menu after `changes`, with a choice of view below its actions. */
const liveItems = (state: Model): Items => {
  const changed = (change: string) => state.changes.includes(change);
  const done = changed("done");

  return [
    ...(changed("unskippable")
      ? []
      : [
          {
            key: done ? "undo" : "skip",
            label: done ? "Undo" : "Skip",
            disabled: changed("disabled"),
            onPress: Message.PickedAction({ name: done ? "Undo" : "Skip" }),
          },
        ]),
    {
      key: "move",
      title: "Move to…",
      items: [
        ...(changed("person") ? [act("abe", "Move to Abe")] : []),
        act("kit", "Move to Kit"),
        act("robin", "Move to Robin"),
      ],
    },
    viewChoices(state),
  ];
};

/**
 * A menu under rows that come and go. "above" adds a row each time it happens,
 * "below" takes one away, and "gone" removes the menu with its chore.
 */
const liveMenu = (h: Html.H<Message>, state: Model) => {
  const count = (change: string) => state.changes.filter((each) => each === change).length;
  const rows = 2 + count("above") - count("below");

  return h.div
    .key("live")
    .class("min-w-0 w-full max-w-80")
    .attr("data-changes", String(state.changes.length))
    .onMount(HearChanges())
    .children(
      Array.from({ length: rows }, (_, index) =>
        h.div.key(`row-${index}`).class("h-12").children("Another chore"),
      ),
      h.div
        .key("menu")
        .children(
          count("gone") === 0 && menu(h, state, "menu-live", "Feed the fish", liveItems(state)),
        ),
      h.div
        .key("after")
        .class("grid")
        .children(
          Array.from({ length: 12 }, (_, index) =>
            Button(h, {
              key: `next-${index}`,
              label: "Next chore",
              onPress: Message.PickedAction({ name: "Next chore" }),
            }),
          ),
        ),
    );
};

export const menuLabels = {
  plain: "Actions",
  icons: "Actions with icons",
  danger: "Danger action",
  disabled: "Disabled action",
  groups: "Grouped actions",
  choices: "Current choice",
  mixed: "Actions and choices",
  choicePair: "Two choice groups",
  twenty: "Twenty actions",
  long: "Long labels",
  edge: "End aligned",
  rows: "In list rows",
  dialog: "Opens a dialog",
  remove: "Removes its row",
  live: "Live updates",
} as const satisfies Record<Kind, string>;

const names: Record<Kind, string> = {
  plain: "Chore",
  icons: "Dinner",
  danger: "List",
  disabled: "Routine",
  groups: "Laundry",
  choices: "Tasks",
  mixed: "Board",
  choicePair: "Sorted",
  twenty: "Calendar",
  long: "Long labels",
  edge: "Edge",
  rows: "Rows",
  dialog: "Rename",
  remove: "Remove",
  live: "Live",
};

const menu = (
  h: Html.H<Message>,
  state: Model,
  id: string,
  name: string,
  list: Items,
  end = false,
) =>
  Menu(h, {
    id,
    open: state.open === id,
    onOpen: Message.OpenedMenu({ id }),
    onClose: Message.ClosedMenu(),
    align: end ? "end" : "start",
    trigger: (part) =>
      Button(h, {
        label: "More",
        accessibleLabel: `More for ${name}`,
        trailingIcon: ellipsis,
        part,
      }),
    items: list,
  });

const draw = (h: Html.H<Message>, state: Model, kind: Kind) => {
  const name = names[kind];
  const id = `menu-${kind}`;

  switch (kind) {
    case "live":
      return liveMenu(h, state);
    case "choices":
    case "mixed":
    case "choicePair":
      return h.div
        .key(kind)
        .class("contents")
        .children(menu(h, state, id, name, choiceItems[kind](state)));
    case "rows":
    case "remove":
      return h.div
        .key(kind)
        .class("min-w-0 w-full max-w-80")
        .children(
          List(h, {
            label: kind === "rows" ? "Menu chores" : "Removable chores",
            children: chores.flatMap((chore) =>
              state.removed.includes(`${kind}-${chore.id}`)
                ? []
                : ListRow(h, {
                    key: chore.id,
                    title: chore.title,
                    detail: chore.detail,
                    trailing: menu(
                      h,
                      state,
                      `menu-${kind}-${chore.id}`,
                      chore.title,
                      [
                        act("edit", "Edit"),
                        {
                          key: "delete",
                          label: "Delete",
                          tone: "danger",
                          onPress: Message.DeletedChore({ id: `${kind}-${chore.id}` }),
                        },
                      ],
                      true,
                    ),
                  }),
            ),
          }),
        );
    case "dialog":
      return h.div
        .key(kind)
        .class("contents")
        .children(
          menu(h, state, id, name, [
            { key: "rename", label: "Rename…", onPress: Message.RenamedChore() },
          ]),
          Dialog(h, {
            id: "menu-rename-dialog",
            open: state.dialog,
            onClose: Message.ClosedDialog(),
            title: "Rename chore",
            children: [
              Field(h, {
                key: "name",
                label: "Chore name",
                labelHidden: true,
                control: (field) =>
                  Input(h, {
                    field,
                    value: state.name,
                    onInput: (value) => Message.EditedName({ value }),
                  }),
              }),
            ],
            actions: (close) => [Button(h, { label: "Cancel", part: close })],
          }),
        );
    case "edge":
      return h.div
        .key(kind)
        .class("box-border flex w-full min-w-0 max-w-80 justify-end")
        .children(menu(h, state, id, name, items.edge, true));
    default:
      return h.div
        .key(kind)
        .class("contents")
        .children(menu(h, state, id, name, items[kind]));
  }
};

const gallerySection = (
  h: Html.H<Message>,
  state: Model,
  title: string,
  kinds: ReadonlyArray<Kind>,
  wide = false,
) =>
  h.section.class("grid min-w-0 grid-cols-1 gap-3").children(
    Heading(h, { level: 3, size: "subtitle", children: [title] }),
    h.div
      .class(
        wide
          ? "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-5"
          : "grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-5",
      )
      .children(
        kinds.map((kind) =>
          h.div
            .key(`gallery-${kind}`)
            .class(
              "grid min-w-0 grid-cols-1 justify-items-start gap-3 rounded-control border border-line bg-surface p-4",
            )
            .children(
              h.p.class("m-0 text-caption text-muted").children(menuLabels[kind]),
              draw(h, state, kind),
            ),
        ),
      ),
  );

/** The menus of one kind, or every kind when no `kind` is given. */
export const MenuExample = Html.component({
  name: "MenuExample",
  props: Schema.Struct({ kind: Schema.optional(Kind) }),
  model,
  message: Message,
}).make({
  init,
  update: {
    OpenedMenu: ($, { id }) => $.evolve({ open: id }),
    ClosedMenu: ($) => $.evolve({ open: null, sent: [...$.model.sent, "closed"] }),
    PickedAction: ($, { name }) => $.evolve({ sent: [...$.model.sent, name] }),
    PickedView: ($, { name }) => $.evolve({ view: name, sent: [...$.model.sent, name] }),
    PickedSort: ($, { name }) => $.evolve({ sort: name, sent: [...$.model.sent, name] }),
    DeletedChore: ($, { id }) =>
      $.evolve({ removed: [...$.model.removed, id], sent: [...$.model.sent, "Delete"] }),
    RenamedChore: ($) => $.evolve({ dialog: true, name: "", sent: [...$.model.sent, "Rename…"] }),
    ClosedDialog: ($) => $.evolve({ dialog: false }),
    EditedName: ($, { value }) => $.evolve({ name: value }),
    ChangedElsewhere: ($, { change }) => $.evolve({ changes: [...$.model.changes, change] }),
  },
  view: (h, state) => {
    const { kind } = h.props;

    const output = h.output
      .class("min-w-0 wrap-anywhere")
      .children(`Sent: ${state.sent.join(", ")}`);

    const one = (each: Kind) => draw(h, state, each);

    return kind === undefined
      ? h.div
          .class("mx-auto grid w-full min-w-0 max-w-5xl grid-cols-1 gap-6")
          .children(
            gallerySection(h, state, "Actions", ["plain", "icons", "danger", "disabled"]),
            gallerySection(h, state, "Structure and selection", [
              "groups",
              "choices",
              "mixed",
              "choicePair",
            ]),
            gallerySection(h, state, "Length and placement", ["twenty", "long", "edge"]),
            gallerySection(h, state, "In context", ["rows", "dialog", "remove"], true),
            output,
          )
      : h.div
          .class("grid min-w-0 grid-cols-1 justify-items-start gap-5")
          .children(one(kind), output);
  },
});

export const menuExamples = {
  plain: { props: { kind: "plain" } },
  icons: { props: { kind: "icons" } },
  danger: { props: { kind: "danger" } },
  disabled: { props: { kind: "disabled" } },
  groups: { props: { kind: "groups" } },
  choices: { props: { kind: "choices" } },
  mixed: { props: { kind: "mixed" } },
  choicePair: { props: { kind: "choicePair" } },
  twenty: { props: { kind: "twenty" } },
  long: { props: { kind: "long" } },
  edge: { props: { kind: "edge" } },
  rows: { props: { kind: "rows" } },
  dialog: { props: { kind: "dialog" } },
  remove: { props: { kind: "remove" } },
  live: { props: { kind: "live" } },
} as const;

export const MenuCases = Case.make(MenuExample, menuExamples);

export const showcase: Showcase = { group: "Overlays", name: "Menu", component: MenuExample };
