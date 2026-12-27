import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DialogInteraction, DialogTrigger } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { ConfirmDialog } from "../../../src/components/ui/confirm-dialog.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Select } from "../../../src/components/ui/select.ts";
import { Sheet, type SheetPart } from "../../../src/components/ui/sheet.ts";
import { Textarea } from "../../../src/components/ui/textarea.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./sheet.cases.css";

/** Every sheet the showcase can open. */
export const sheetKinds = [
  "details",
  "content",
  "long",
  "form",
  "editor",
  "rename",
  "longTitle",
  "refuses",
  "nested",
  "rtl",
  "elsewhere",
  "asking",
] as const;

const Kind = Schema.Literals(sheetKinds);

type Kind = typeof Kind.Type;

const Message = UiSchema.TaggedEnum({
  OpenedSheet: { kind: Kind },
  PressedElsewhere: { method: DialogInteraction },
  ClosedSheet: {},
  RefusedClose: {},
  SubmittedSheet: {},
  StoppedTimers: {},
  OpenedRemoval: {},
  ClosedRemoval: {},
  EditedFilter: { name: Schema.String, value: Schema.String },
  AskedToDiscard: {},
  KeptEditing: {},
  DiscardedDraft: {},
  WaitedToClose: {},
});

type Message = typeof Message.Type;

const model = Schema.Struct({
  open: Schema.NullOr(Kind),
  method: Schema.NullOr(DialogInteraction),
  removal: Schema.Boolean,
  closed: Schema.Int,
  refused: Schema.Int,
  submitted: Schema.Boolean,
  saved: Schema.Int,
  filters: Schema.Record(Schema.String, Schema.String),
  asking: Schema.Boolean,
  emptied: Schema.Boolean,
});

type Model = typeof model.Type;

const init = (): Model => ({
  open: null,
  method: null,
  removal: false,
  closed: 0,
  refused: 0,
  submitted: false,
  saved: 0,
  filters: {},
  asking: false,
  emptied: false,
});

const names: Record<Kind, string> = {
  details: "See piano lesson",
  content: "See kitchen timers",
  long: "See party plan",
  form: "Filter chores",
  editor: "Edit swim lesson",
  rename: "Rename list",
  longTitle: "See long title",
  refuses: "See running timers",
  nested: "See dinner plan",
  rtl: "See timers right to left",
  elsewhere: "See packing list",
  asking: "Add task",
};

const CloseLater = Command.make(
  "LibrarySheetExample/CloseLater",
  { args: { wait: Schema.Int } },
  ({ wait }) => Effect.sleep(wait).pipe(Effect.as(Message.WaitedToClose())),
);

type Close = SheetPart<Message>;

const text = <M>(h: Html.H<M>, content: string) =>
  h.p.key(content).class("fd-sheet-text").attr("dir", "auto").children(content);

const packing = [
  "Swimsuit and two towels",
  "Sunscreen",
  "Water bottles",
  "Sandwiches for four",
  "Apple slices",
  "Goggles",
  "Flip-flops",
  "A dry change of clothes",
  "Library books to return on the way",
  "Picnic blanket",
  "Sun hats",
  "First-aid pouch",
  "Phone charger",
  "Coins for the lockers",
  "Bug spray",
  "Frisbee",
];

const chips = ["Today", "Tomorrow", "This week", "Kit’s chores", "Ana’s chores", "Overdue only"];

const people = ["Everyone", "Kit", "Ana"].map((value) => ({ value, label: value }));

const edited = (name: string) => (value: string) => Message.EditedFilter({ name, value });

const form = (h: Html.H<Message>, filters: Model["filters"]) => [
  Field(h, {
    key: "sheet-search",
    label: "Search chores",
    control: (field) =>
      Input(h, { field, value: filters.search ?? "Feed the cat", onInput: edited("search") }),
  }),
  Field(h, {
    key: "sheet-person",
    label: "Who",
    kind: "popup",
    control: (field) =>
      Select(h, {
        field,
        value: filters.person ?? "Everyone",
        options: people,
        onSelect: edited("person"),
      }),
  }),
  Field(h, {
    key: "sheet-days",
    label: "Days ahead",
    control: (field) =>
      field
        .part(h.input.class("fd-sheet-range"))
        .attr("type", "range")
        .attr("min", "0")
        .attr("max", "14")
        .attr("value", "7"),
  }),
  Field(h, {
    key: "sheet-note",
    label: "Note",
    optional: true,
    control: (field) => Textarea(h, { field, value: filters.note ?? "", onInput: edited("note") }),
  }),
  h.div
    .key("chips")
    .class("fd-sheet-chips")
    .attrs({ role: "group", "aria-label": "Quick filters", tabindex: "0" })
    .children(chips.map((chip) => h.span.key(chip).class("fd-sheet-chip").children(chip))),
  ...packing.slice(0, 8).map((item) => text(h, item)),
];

/** The values each editor starts with. Its required field is last. */
const drafts = {
  editor: { title: "Swim lesson", place: "Lakeside pool", bring: "Goggles and a towel" },
  rename: { name: "Weekend shop" },
};

const draft = (filters: Model["filters"], name: string, initial: string) =>
  filters[name] ?? initial;

const required = (
  h: Html.H<Message>,
  state: Model,
  name: string,
  label: string,
  initial: string,
) => {
  const value = draft(state.filters, name, initial);

  return Field(h, {
    key: `sheet-${name}`,
    label,
    error:
      state.submitted && value.trim() === "" ? "Write something here before saving." : undefined,
    control: (field) => Input(h, { field, value, onInput: edited(name), enterKey: "done" }),
  });
};

const editorFields = (h: Html.H<Message>, state: Model) => [
  Field(h, {
    key: "sheet-title",
    label: "Title",
    control: (field) =>
      Input(h, {
        field,
        value: draft(state.filters, "title", drafts.editor.title),
        onInput: edited("title"),
      }),
  }),
  Field(h, {
    key: "sheet-place",
    label: "Where",
    control: (field) =>
      Input(h, {
        field,
        value: draft(state.filters, "place", drafts.editor.place),
        onInput: edited("place"),
      }),
  }),
  Field(h, {
    key: "sheet-driver",
    label: "Who drives",
    kind: "popup",
    control: (field) =>
      Select(h, {
        field,
        value: state.filters.driver ?? "Everyone",
        options: people,
        onSelect: edited("driver"),
      }),
  }),
  Field(h, {
    key: "sheet-note",
    label: "Note",
    optional: true,
    control: (field) =>
      Textarea(h, { field, value: state.filters.note ?? "", onInput: edited("note") }),
  }),
  required(h, state, "bring", "What to bring", drafts.editor.bring),
];

const save = (h: Html.H<Message>) => (close: Close) => [
  Button(h, { key: "cancel", label: "Cancel", part: close }),
  Button(h, { key: "save", label: "Save", variant: "primary", type: "submit" }),
];

const done = (h: Html.H<Message>) => (close: Close) => [
  Button(h, { label: "Done", variant: "primary", part: close }),
];

const sheet = (h: Html.H<Message>, kind: Kind, state: Model) => {
  const shared = {
    id: `sheet-${kind}`,
    open: state.open === kind,
    onClose: Message.ClosedSheet(),
  };

  const opener = {
    ...shared,
    onOpen: Message.OpenedSheet({ kind }),
    trigger: (part: Close) => Button(h, { label: names[kind], part }),
  };

  switch (kind) {
    case "details":
      return Sheet(h, {
        ...opener,
        title: "Piano lesson",
        description: "Thursday, 4:30 – 5:15 PM",
        children: [
          text(h, "Kit · Ms. Alvarez’s house, 14 Juniper Lane"),
          text(h, "Bring the blue practice book and the signed recital form."),
        ],
        actions: (close) => [
          Button(h, { key: "close", label: "Not now", part: close }),
          Button(h, { key: "edit", label: "Edit event", variant: "primary", part: close }),
        ],
      });
    case "content":
      return Sheet(h, {
        ...opener,
        title: "Kitchen timers",
        children: [text(h, "Pasta · 8:12 left"), text(h, "Bread · 41:05 left")],
      });
    case "long":
      return Sheet(h, {
        ...opener,
        title: "Pool day",
        description: "Saturday afternoon",
        children: packing.map((item) => text(h, item)),
        actions: done(h),
      });
    case "form":
      return Sheet(h, {
        ...opener,
        title: "Filter chores",
        children: form(h, state.filters),
        actions: done(h),
      });
    case "editor":
    case "rename":
      return Sheet(h, {
        ...opener,
        title: kind === "editor" ? "Swim lesson" : "Rename list",
        onSubmit: Message.SubmittedSheet(),
        keepOpenOnOutsidePress: true,
        children:
          kind === "editor"
            ? editorFields(h, state)
            : [required(h, state, "name", "List name", drafts.rename.name)],
        actions: save(h),
      });
    case "longTitle":
      return Sheet(h, {
        ...opener,
        title: "Supercalifragilisticexpialidocioushouseholdcelebration",
        description: "Pneumonoultramicroscopicsilicovolcanoconiosisawareness",
        children: [text(h, "Donaudampfschifffahrtsgesellschaftskapitänskajüte")],
        actions: done(h),
      });
    case "refuses":
      return Sheet(h, {
        ...opener,
        onClose: Message.RefusedClose(),
        title: "Running timers",
        children: [
          text(h, "Stop the timers to close this."),
          h.p
            .key("status")
            .class("fd-sheet-text")
            .attr("role", "status")
            .children(state.refused > 0 ? `Still running. Close requests: ${state.refused}` : ""),
        ],
        actions: () => [
          Button(h, {
            label: "Stop timers",
            variant: "danger",
            onPress: Message.StoppedTimers(),
          }),
        ],
      });
    case "nested":
      return Sheet(h, {
        ...opener,
        title: "Tuesday dinner",
        description: "Tacos",
        children: [
          text(h, "Black beans, salsa and lime."),
          Dialog(h, {
            id: "sheet-removal",
            open: state.removal,
            onOpen: Message.OpenedRemoval(),
            onClose: Message.ClosedRemoval(),
            trigger: (part) => Button(h, { label: "Remove dinner", variant: "danger", part }),
            title: "Remove dinner?",
            children: [text(h, "Tacos comes off Tuesday.")],
            actions: (close) => [Button(h, { label: "Keep it", part: close })],
          }),
        ],
      });
    case "rtl":
      return h.div.attr("dir", "rtl").children(
        Sheet(h, {
          ...opener,
          title: "מטבח",
          description: "שני טיימרים",
          children: [text(h, "פסטה · 8:12"), text(h, "לחם · 41:05")],
          actions: (close) => [Button(h, { label: "סיום", part: close })],
        }),
      );
    case "elsewhere":
      return h.div.class("fd-showcase-row__examples").children(
        DialogTrigger(h, {
          element: h.button.id("packing-trigger").class("fd-sheet-plain"),
          props: { open: shared.open, popupId: shared.id },
          onPress: ({ method }) => Message.PressedElsewhere({ method }),
        }).children(names[kind]),
        Sheet(h, {
          ...shared,
          triggerId: "packing-trigger",
          openMethod: state.method,
          title: "Packing list",
          children: packing.slice(0, 4).map((item) => text(h, item)),
        }),
      );
    case "asking":
      return Sheet(h, {
        ...opener,
        onClose: Message.AskedToDiscard(),
        title: state.emptied ? "" : "Add task",
        children: state.emptied
          ? []
          : [
              required(h, state, "name", "Title", ""),
              ConfirmDialog(h, {
                id: "sheet-asking",
                open: state.asking,
                title: "Discard your changes?",
                message: "You’ll lose what you changed.",
                cancelLabel: "Keep editing",
                confirm: { label: "Discard", onPress: Message.DiscardedDraft() },
                onCancel: Message.KeptEditing(),
              }),
            ],
      });
  }
};

/**
 * The sheet of one kind and the button that opens it, or every kind when no
 * `kind` is given.
 */
export const LibrarySheetExample = Html.component({
  name: "LibrarySheetExample",
  props: Schema.Struct({
    kind: Schema.optional(Kind),
    /** How long after "Discard" the sheet closes. Without it, both close at once. */
    wait: Schema.optional(Schema.Int),
  }),
  model,
  message: Message,
}).make({
  init,
  update: {
    OpenedSheet: ($, { kind }) =>
      $.evolve({ open: kind, refused: 0, submitted: false, filters: {}, emptied: false }),
    AskedToDiscard: ($) => $.evolve({ asking: true }),
    KeptEditing: ($) => $.evolve({ asking: false }),
    DiscardedDraft: ($) => {
      const { wait } = $.props;

      return wait === undefined
        ? $.evolve({ asking: false, open: null, emptied: true })
        : $.evolve({ asking: false }).run(CloseLater.make({ wait }));
    },
    WaitedToClose: ($) => $.evolve({ open: null, emptied: true }),
    SubmittedSheet: ($) => {
      const required = $.model.open === "rename" ? "name" : "bring";

      return $.model.filters[required]?.trim() === ""
        ? $.evolve({ submitted: true })
        : $.evolve({ open: null, saved: $.model.saved + 1 });
    },
    PressedElsewhere: ($, { method }) => $.evolve({ open: "elsewhere", method }),
    ClosedSheet: ($) => $.evolve({ open: null, closed: $.model.closed + 1 }),
    RefusedClose: ($) => $.evolve({ refused: $.model.refused + 1 }),
    StoppedTimers: ($) => $.evolve({ open: null }),
    OpenedRemoval: ($) => $.evolve({ removal: true }),
    ClosedRemoval: ($) => $.evolve({ removal: false }),
    EditedFilter: ($, { name, value }) =>
      $.evolve({ filters: { ...$.model.filters, [name]: value } }),
  },
  view: (h, state) => {
    const { kind } = h.props;
    const saved = state.saved > 0 ? `, saved: ${state.saved}` : "";
    const output = h.output(`Closed: ${state.closed}, refused: ${state.refused}${saved}`);
    const draw = (each: Kind) => sheet(h, each, state);

    return kind === undefined
      ? h.div
          .class("fd-showcase")
          .children(
            ShowcaseRow(h, "Reading", draw("details"), draw("content"), draw("long")),
            ShowcaseRow(h, "Working through", draw("form"), draw("refuses"), draw("nested")),
            ShowcaseRow(h, "Editing", draw("editor"), draw("rename")),
            ShowcaseRow(h, "Long text and direction", draw("longTitle"), draw("rtl")),
            ShowcaseRow(h, "Trigger drawn elsewhere", draw("elsewhere")),
            output,
          )
      : h.div
          .class("fd-showcase")
          .style({ padding: "1rem" })
          .children(h.div.class("fd-showcase-row__examples").children(draw(kind)), output);
  },
});

/** Sheet props for the workbench, the story and tests. */
export const sheetExamples = {
  details: { props: { kind: "details" } },
  content: { props: { kind: "content" } },
  long: { props: { kind: "long" } },
  form: { props: { kind: "form" } },
  editor: { props: { kind: "editor" } },
  rename: { props: { kind: "rename" } },
  longTitle: { props: { kind: "longTitle" } },
  refuses: { props: { kind: "refuses" } },
  nested: { props: { kind: "nested" } },
  rtl: { props: { kind: "rtl" } },
  elsewhere: { props: { kind: "elsewhere" } },
  asking: { props: { kind: "asking" } },
  askingThenClosing: { props: { kind: "asking", wait: 0 } },
  askingThenClosingLater: { props: { kind: "asking", wait: 60 } },
  askingThenClosingAfter: { props: { kind: "asking", wait: 500 } },
} as const;

/** Sheet states as cases. */
export const SheetCases = Case.make(LibrarySheetExample, sheetExamples);

/** Sheet's entry in the library overview. */
export const showcase: Showcase = {
  group: "Overlays",
  name: "Sheet",
  component: LibrarySheetExample,
};
