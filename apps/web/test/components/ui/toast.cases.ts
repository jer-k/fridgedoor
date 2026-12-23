import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import {
  closeToast,
  showToast,
  ToastPreview,
  ToastRegion,
  Toasts,
  toastTones,
  type ToastOptions,
} from "../../../src/components/ui/toast.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

/** The sets of buttons the example can draw. */
export const toastKinds = ["tones", "saving", "many", "long", "dialog", "rtl"] as const;

const Kind = Schema.Literals(toastKinds);

type Kind = typeof Kind.Type;

const chores = {
  plain: { id: "bins", title: "Bin day is tomorrow" },
  detail: { id: "list", title: "List shared", detail: "Sam and Kit can edit Groceries." },
  success: { id: "dinner", title: "Dinner moved to Friday", tone: "success" },
  successDetail: {
    id: "event",
    title: "Event added",
    detail: "Piano lesson, Thursday at 4:30 PM",
    tone: "success",
  },
  danger: { id: "chore", title: "Couldn't save that chore", tone: "danger" },
  dangerDetail: {
    id: "feed",
    title: "Couldn't sync the school calendar",
    detail: "Open Settings to check the address.",
    tone: "danger",
  },
  loading: { id: "import", title: "Importing calendar…", tone: "loading" },
  long: {
    id: "long",
    title: "The dentist and swimming practice were both moved to Thursday afternoon",
    detail: "Ask someone else to do the pickup, or move one of them back to Wednesday.",
    tone: "success",
  },
  unbroken: {
    id: "unbroken",
    title: "Supercalifragilisticexpialidocioushouseholdcelebration",
    detail: "https://calendar.example.com/feeds/supercalifragilisticexpialidocious.ics",
    tone: "danger",
  },
  rtl: {
    id: "rtl",
    title: "انتقل العشاء إلى الجمعة",
    detail: "تم الحفظ",
    tone: "success",
  },
  saving: { id: "save", title: "Saving…", tone: "loading" },
  saved: { id: "save", title: "Saved", tone: "success" },
  failed: {
    id: "save",
    title: "Couldn't save that chore",
    detail: "Check the connection and try again.",
    tone: "danger",
  },
} satisfies Record<string, ToastOptions>;

type Name = keyof typeof chores;

const Name = Schema.Literals([
  "plain",
  "detail",
  "success",
  "successDetail",
  "danger",
  "dangerDetail",
  "loading",
  "long",
  "unbroken",
  "rtl",
  "saving",
  "saved",
  "failed",
]);

const Message = UiSchema.TaggedEnum({
  PressedPost: { name: Name },
  PressedFour: {},
  PressedFlood: {},
  PressedClose: {},
  OpenedDialog: {},
  ClosedDialog: {},
});

const four: ReadonlyArray<Name> = ["success", "detail", "danger"];

const posted = (name: Name) => showToast(chores[name]);

const flooded = (index: number) =>
  showToast({
    id: `flood-${index}`,
    title: `Chore ${index + 1} saved`,
    tone: index % 2 === 0 ? "success" : "danger",
  });

const ToastPosters = Html.component({
  name: "ToastPosters",
  props: Schema.Struct({ kind: Kind }),
  model: Schema.Struct({ dialog: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ dialog: false }),
  update: {
    PressedPost: ($, { name }) => $.send(Toasts, posted(name)),
    PressedFour: ($) =>
      four.reduce((step, name) => step.send(Toasts, posted(name)), $.send(Toasts, posted("plain"))),
    PressedFlood: ($) =>
      Array.from({ length: 200 }, (_, index) => flooded(index)).reduce(
        (step, request) => step.send(Toasts, request),
        $.send(Toasts, flooded(0)),
      ),
    PressedClose: ($) => $.send(Toasts, closeToast("save")),
    OpenedDialog: ($) => $.evolve({ dialog: true }),
    ClosedDialog: ($) => $.evolve({ dialog: false }),
  },
  view: (h, { dialog }) => {
    const post = (label: string, name: Name): View.Element<typeof Message.Type> =>
      Button(h, { key: label, label, onPress: Message.PressedPost({ name }) });

    const rows: Record<Kind, ReadonlyArray<View.Element<typeof Message.Type>>> = {
      tones: [
        post("Plain toast", "plain"),
        post("Plain with detail", "detail"),
        post("Success toast", "success"),
        post("Success with detail", "successDetail"),
        post("Danger toast", "danger"),
        post("Danger with detail", "dangerDetail"),
        post("Loading toast", "loading"),
      ],
      saving: [
        post("Start saving", "saving"),
        post("Finish saving", "saved"),
        post("Fail saving", "failed"),
        Button(h, { label: "Drop saving", onPress: Message.PressedClose() }),
      ],
      many: [
        Button(h, { label: "Post four", onPress: Message.PressedFour() }),
        Button(h, { label: "Post two hundred", onPress: Message.PressedFlood() }),
      ],
      long: [post("Long message", "long"), post("Long word", "unbroken")],
      dialog: [],
      rtl: [post("Right to left", "rtl")],
    };

    return h.div.class("fd-showcase-row__examples").children(
      ...rows[h.props.kind],
      h.props.kind === "dialog" &&
        Dialog(h, {
          id: "toast-dialog",
          open: dialog,
          onOpen: Message.OpenedDialog(),
          onClose: Message.ClosedDialog(),
          trigger: (part) => Button(h, { label: "Edit chore with toasts", part }),
          title: "Edit chore",
          children: [post("Fail from dialog", "failed"), post("Save from dialog", "saved")],
          actions: (close) => [Button(h, { label: "Close", part: close })],
        }),
    );
  },
});

const row = <M, R>(h: Html.H<M>, title: string, example: View.Input<M, R>) =>
  h.div
    .key(title)
    .class("fd-showcase-row")
    .children(h.p.class("fd-showcase-row__title").children(title), example);

/**
 * The buttons of one kind inside a `ToastRegion`, or of every kind when no
 * `kind` is given. `rtl` draws the whole region right to left.
 */
export const ToastExample = Html.component({
  name: "ToastExample",
  props: Schema.Struct({ kind: Schema.optional(Kind), rtl: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { kind, rtl } = h.props;
    const kinds = kind === undefined ? toastKinds : [kind];

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .attr("dir", rtl === true ? "rtl" : undefined)
      .children(
        ToastRegion(h, {
          children: kinds.map((each) => ToastPosters(h, { key: each, props: { kind: each } })),
        }),
      );
  },
});

/** Toast props for the workbench, the story and tests. */
export const toastExamples = {
  tones: { props: { kind: "tones" } },
  saving: { props: { kind: "saving" } },
  many: { props: { kind: "many" } },
  long: { props: { kind: "long" } },
  dialog: { props: { kind: "dialog" } },
  rtl: { props: { kind: "rtl", rtl: true } },
} as const;

/** Toast states as cases. */
export const ToastCases = Case.make(ToastExample, toastExamples);

const titles: Record<(typeof toastTones)[number], string> = {
  success: "Dinner moved to Friday",
  danger: "Couldn't save that chore",
  loading: "Importing calendar…",
};

/** Every state of Toast, for the library overview. */
export const ToastShowcase = Html.component({
  name: "ToastShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("fd-showcase").children(
      ToastRegion(h, {
        children: [
          row(h, "Tones", ToastPosters(h, { key: "tones", props: { kind: "tones" } })),
          row(h, "Replaced by id", ToastPosters(h, { key: "saving", props: { kind: "saving" } })),
          row(h, "Many at once", ToastPosters(h, { key: "many", props: { kind: "many" } })),
          row(h, "Long text", ToastPosters(h, { key: "long", props: { kind: "long" } })),
          row(h, "Over a dialog", ToastPosters(h, { key: "dialog", props: { kind: "dialog" } })),
        ],
      }),
      ShowcaseRow(
        h,
        "The look, without announcing",
        h.div
          .class("fd-showcase-narrow")
          .children(
            ...toastTones.map((tone) => ToastPreview(h, { title: titles[tone], tone })),
            ToastPreview(h, { title: "List shared", detail: "Sam and Kit can edit Groceries." }),
          ),
      ),
    ),
});

/** Toast's entry in the library overview. */
export const showcase: Showcase = { group: "Feedback", name: "Toast", component: ToastShowcase };
