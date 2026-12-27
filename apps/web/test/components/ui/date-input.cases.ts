import { Schema } from "effect";
import { UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import {
  DateInput,
  DateDraft,
  emptyDateDraft,
  checkDate,
} from "../../../src/components/ui/date-input.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import "./date-input.cases.css";

const Day = Schema.NullOr(Schema.String);

const Message = UiSchema.TaggedEnum({
  EditedDate: { end: Schema.Boolean, draft: DateDraft },
  ChangedDay: { value: Day },
  ChangedEnd: { value: Day },
  ChangedElsewhere: {},
  ChangedName: { value: Schema.String },
  Opened: {},
  Closed: {},
  Submitted: {},
});

type Message = typeof Message.Type;

const exampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.optional(Day),
  today: Schema.optional(Schema.String),
  min: Schema.optional(Schema.String),
  max: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  error: Schema.optional(Schema.String),
  optional: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  locale: Schema.optional(Schema.String),
  opener: Schema.optional(Schema.String),
  layout: Schema.optional(
    Schema.Literals(["field", "narrow", "pair", "rtl", "form", "dialog", "sheet", "lowDialog"]),
  ),
});

const fillers = ["Who is going", "Where to", "What to bring", "Who drives", "Snack"];

export const DateInputExample = Html.component({
  name: "DateInputExample",
  props: exampleProps,
  model: Schema.Struct({
    startDraft: DateDraft,
    endDraft: DateDraft,
    changed: Schema.Boolean,
    day: Day,
    end: Day,
    sent: Schema.Array(Day),
    saved: Schema.NullOr(Schema.String),
    open: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({
    startDraft: emptyDateDraft,
    endDraft: emptyDateDraft,
    changed: false,
    day: null,
    end: null,
    sent: [],
    saved: null,
    open: false,
  }),
  update: {
    EditedDate: ($, { end, draft }) => $.evolve(end ? { endDraft: draft } : { startDraft: draft }),
    ChangedDay: ($, { value }) =>
      $.evolve({
        startDraft: emptyDateDraft,
        changed: true,
        day: value,
        sent: (sent) => [...sent, value],
      }),
    ChangedEnd: ($, { value }) => $.evolve({ endDraft: emptyDateDraft, end: value }),
    ChangedElsewhere: ($) => $.evolve({ changed: true, day: "2026-12-31" }),
    ChangedName: ($) => $.model,
    Opened: ($) => $.evolve({ open: true }),
    Closed: ($) => $.evolve({ open: false, startDraft: emptyDateDraft, endDraft: emptyDateDraft }),
    Submitted: ($) => {
      const value = $.model.changed ? $.model.day : ($.props.value ?? null);

      const current = checkDate({
        ...$.props,
        locale: $.props.locale ?? "en-US",
        draft: $.model.startDraft,
        value,
      });

      return current.value === undefined
        ? $.evolve({ startDraft: { ...$.model.startDraft, attempted: true } })
        : $.evolve({ saved: String(current.value) });
    },
  },
  view: (h, model) => {
    const { label, hint, error, optional, disabled, locale = "en-US" } = h.props;
    const today = h.props.today ?? "2026-12-22";
    const layout = h.props.layout ?? "field";
    const day = model.changed ? model.day : (h.props.value ?? null);

    const date = (
      key: string,
      name: string,
      value: string | null,
      onChange: (value: string | null) => Message,
      min = h.props.min,
    ) => {
      const draft = key === "end" ? model.endDraft : model.startDraft;

      const dateOptions = {
        draft,
        value,
        min,
        max: h.props.max,
        required: h.props.required,
        locale,
      };

      const checked = checkDate(dateOptions);

      return Field(h, {
        key,
        label: name,
        kind: "popup",
        hint,
        error: error ?? checked.error,
        optional,
        disabled,
        control: (field) =>
          DateInput(h, {
            field,
            ...dateOptions,
            today,
            onDraft: (next) => Message.EditedDate({ end: key === "end", draft: next }),
            onChange,
          }),
      });
    };

    const first = date("day", label, day, (value) => Message.ChangedDay({ value }));
    const log = h.p.class("sr-only").attr("role", "log").children(JSON.stringify(model.sent));

    if (layout === "pair") {
      return h.div.class("fd-showcase-narrow fd-date-input-cases__narrow").children(
        h.div.class("fd-date-input-cases__pair").children(
          first,
          date(
            "end",
            "End date",
            model.end ?? day,
            (value) => Message.ChangedEnd({ value }),
            day ?? undefined,
          ),
        ),
      );
    }

    if (layout === "form") {
      return h.form
        .class("fd-date-input-cases__form")
        .on("submit", Message.Submitted(), { preventDefault: true })
        .children(
          first,
          Button(h, { label: "Save", type: "submit", variant: "primary" }),
          Button(h, { label: "Change elsewhere", onPress: Message.ChangedElsewhere() }),
          h.p.attr("role", "status").children(model.saved === null ? "" : `Saved ${model.saved}`),
          log,
        );
    }

    if (layout === "dialog" || layout === "lowDialog" || layout === "sheet") {
      const Overlay = layout === "sheet" ? Sheet : Dialog;

      const content: ReadonlyArray<View.Input<Message, never>> = [
        ...(layout === "lowDialog"
          ? fillers.map((name) =>
              Field(h, {
                key: name,
                label: name,
                control: (field) =>
                  Input(h, {
                    field,
                    value: "",
                    onInput: (value) => Message.ChangedName({ value }),
                  }),
              }),
            )
          : []),
        first,
        log,
      ];

      return Overlay(h, {
        open: model.open,
        onOpen: Message.Opened(),
        onClose: Message.Closed(),
        title: label,
        trigger: (part) => Button(h, { label: h.props.opener ?? `Open ${label}`, part }),
        children: content,
        actions: (close) => [Button(h, { label: "Done", part: close })],
      });
    }

    return h.div
      .class(layout === "narrow" ? "fd-showcase-narrow fd-date-input-cases__narrow" : "")
      .attr("dir", layout === "rtl" ? "rtl" : "ltr")
      .children(first, log);
  },
});

const party = { label: "Party date", value: "2026-12-22" } as const;

/** Date input props for the workbench, the story and tests. */
export const dateInputExamples = {
  filled: { props: party },
  empty: { props: { label: "Appointment date" } },
  hint: { props: { ...party, hint: "The day everyone arrives" } },
  error: { props: { label: "Due date", error: "Choose a due date" } },
  disabled: { props: { ...party, disabled: true } },
  optional: { props: { label: "Remind me on", optional: true } },
  limits: {
    props: {
      label: "Visit date",
      value: "2026-12-22",
      min: "2026-12-10",
      max: "2027-01-15",
      hint: "Between December 10 and January 15",
    },
  },
  pair: { props: { label: "Start date", value: "2026-12-22", layout: "pair" } },
  rightToLeft: { props: { ...party, layout: "rtl" } },
  sixWeeks: { props: { label: "Camp date", value: "2026-08-15" } },
  leapDay: { props: { label: "Leap day", value: "2028-02-29" } },
  british: { props: { ...party, locale: "en-GB" } },
  unreadable: { props: { label: "Imported date", value: "2026-02-30" } },
  narrow: {
    props: {
      label: "Date the whole family visits Grandma and Grandpa",
      value: "2026-12-22",
      layout: "narrow",
    },
  },
  form: { props: { ...party, layout: "form" } },
  dialog: { props: { ...party, layout: "dialog", opener: "Add a school trip" } },
  sheet: { props: { ...party, layout: "sheet", opener: "Plan the picnic" } },
  lowInDialog: { props: { ...party, layout: "lowDialog", opener: "Arrange a sleepover" } },
} as const;

/** Date input states as cases. */
export const DateInputCases = Case.make(DateInputExample, dateInputExamples);

/** Every state of Date input, for the library overview. */
export const DateInputShowcase = Html.component({
  name: "DateInputShowcase",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const show = (key: keyof typeof dateInputExamples) =>
      h.div
        .key(key)
        .class("fd-date-input-cases__cell")
        .children(DateInputExample(h, { key, props: dateInputExamples[key].props }));

    return h.div.class("fd-showcase").children(
      ShowcaseRow(h, "Empty and filled", show("filled"), show("empty"), show("hint")),
      ShowcaseRow(h, "States", show("error"), show("disabled"), show("optional")),
      ShowcaseRow(h, "Limits and locale", show("limits"), show("british"), show("unreadable")),
      ShowcaseRow(h, "Side by side and narrow", show("pair"), show("narrow")),
      ShowcaseRow(h, "Right to left", show("rightToLeft")),
      ShowcaseRow(h, "Overlays", show("dialog"), show("sheet"), show("lowInDialog")),
      ShowcaseRow(
        h,
        "In a card",
        h.div.class("fd-date-input-cases__cell").children(
          Card(h, {
            title: "Count down to a birthday",
            headingLevel: 3,
            children: [show("sixWeeks"), show("leapDay")],
          }),
        ),
      ),
    );
  },
});

/** Date input's entry in the library overview. */
export const showcase: Showcase = {
  group: "Forms",
  name: "Date input",
  component: DateInputShowcase,
};
