import { Schema } from "effect";
import { UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { Field } from "../../../src/components/ui/field.ts";
import { Heading } from "../../../src/components/ui/heading.ts";
import { Input } from "../../../src/components/ui/input.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { TimeInput } from "../../../src/components/ui/time-input.ts";
import type { Showcase } from "./showcase.ts";

const Time = Schema.NullOr(Schema.String);

const Message = UiSchema.TaggedEnum({
  ChangedTime: { value: Time },
  ChangedEnd: { value: Time },
  ChangedElsewhere: {},
  ChangedName: { value: Schema.String },
  Opened: {},
  Closed: {},
  Submitted: {},
});

type Message = typeof Message.Type;

export const timeInputExampleProps = Schema.Struct({
  label: Schema.String,
  value: Schema.optional(Time),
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

const fillers = ["Who is cooking", "What is for dinner", "Who sets the table", "Drinks", "Treat"];

export const TimeInputExample = Html.component({
  name: "TimeInputExample",
  props: timeInputExampleProps,
  model: Schema.Struct({
    changed: Schema.Boolean,
    time: Time,
    end: Time,
    sent: Schema.Array(Time),
    saved: Schema.NullOr(Schema.String),
    open: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({
    changed: false,
    time: null,
    end: "12:00",
    sent: [],
    saved: null,
    open: false,
  }),
  update: {
    ChangedTime: ($, { value }) =>
      $.evolve({ changed: true, time: value, sent: (sent) => [...sent, value] }),
    ChangedEnd: ($, { value }) => $.evolve({ end: value }),
    ChangedElsewhere: ($) => $.evolve({ changed: true, time: "20:15" }),
    ChangedName: ($) => $.model,
    Opened: ($) => $.evolve({ open: true }),
    Closed: ($) => $.evolve({ open: false }),
    Submitted: ($) =>
      $.evolve({
        saved: String($.model.changed ? $.model.time : ($.props.value ?? null)),
      }),
  },
  view: (h, model) => {
    const { label, hint, error, optional, disabled, locale = "en-US" } = h.props;
    const layout = h.props.layout ?? "field";
    const time = model.changed ? model.time : (h.props.value ?? null);

    const box = (
      key: string,
      name: string,
      value: string | null,
      onChange: (value: string | null) => Message,
    ) =>
      Field(h, {
        key,
        label: name,
        kind: "popup",
        hint,
        error,
        optional,
        disabled,
        control: (field) =>
          TimeInput(h, { field, value, required: h.props.required, locale, onChange }),
      });

    const first = box("time", label, time, (value) => Message.ChangedTime({ value }));
    const log = h.p.class("sr-only").attr("role", "log").children(JSON.stringify(model.sent));

    if (layout === "pair") {
      return h.div.class("w-full max-w-80 min-w-0").children(
        h.div
          .class(
            "grid grid-cols-[repeat(auto-fit,minmax(min(100%,calc(var(--fd-orchard-target-size)+6.6em)),1fr))] gap-2",
          )
          .children(
            first,
            box("end", "End time", model.end, (value) => Message.ChangedEnd({ value })),
          ),
        log,
      );
    }

    if (layout === "form") {
      return h.form
        .attr("aria-label", label)
        .class("grid gap-3")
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
      .class(layout === "narrow" ? "w-full max-w-80 min-w-0" : "min-w-0")
      .attr("dir", layout === "rtl" ? "rtl" : "ltr")
      .children(first, log);
  },
});

const dinner = { label: "Dinner time", value: "18:30" } as const;

export const timeInputExamples = {
  filled: { props: dinner },
  empty: { props: { label: "Pickup time" } },
  hint: { props: { ...dinner, hint: "When everyone should be home" } },
  error: { props: { label: "Due time", error: "Choose a due time" } },
  disabled: { props: { ...dinner, disabled: true } },
  optional: { props: { label: "Remind me at", optional: true } },
  required: { props: { ...dinner, required: true } },
  british: { props: { ...dinner, locale: "en-GB" } },
  britishEmpty: { props: { label: "Bin collection", locale: "en-GB" } },
  oddMinute: { props: { label: "School bus", value: "07:42" } },
  midnight: { props: { label: "Screen dims at", value: "00:00" } },
  noon: { props: { label: "Lunch time", value: "12:00" } },
  seconds: { props: { label: "Imported time", value: "09:30:15" } },
  unreadable: { props: { label: "Broken time", value: "25:00" } },
  pair: { props: { label: "Start time", value: "10:00", layout: "pair" } },
  rightToLeft: { props: { ...dinner, layout: "rtl" } },
  narrow: {
    props: {
      label: "Time the whole family leaves for Grandma and Grandpa",
      value: "12:45",
      layout: "narrow",
    },
  },
  form: { props: { ...dinner, layout: "form" } },
  requiredForm: { props: { label: "Leave by", required: true, layout: "form" } },
  dialog: { props: { ...dinner, layout: "dialog", opener: "Plan a late supper" } },
  sheet: { props: { ...dinner, layout: "sheet", opener: "Schedule the bath" } },
  lowInDialog: { props: { ...dinner, layout: "lowDialog", opener: "Set up a feast" } },
} as const;

export const TimeInputCases = Case.make(TimeInputExample, timeInputExamples);

export const TimeInputShowcase = Html.component({
  name: "TimeInputShowcase",
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const show = (key: keyof typeof timeInputExamples, heading: string) =>
      h.div
        .key(key)
        .class("grid w-full min-w-0 grid-cols-1 self-start gap-2")
        .children(
          Heading(h, { level: 3, children: [heading] }),
          TimeInputExample(h, { key, props: timeInputExamples[key].props }),
        );

    return h.div
      .class(
        "mx-auto grid w-full min-w-0 max-w-5xl grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-5",
      )
      .children(
        show("filled", "Filled"),
        show("empty", "Empty"),
        show("hint", "Hint"),
        show("error", "Error"),
        show("disabled", "Disabled"),
        show("optional", "Optional"),
        show("required", "Required"),
        show("british", "24-hour clock"),
        show("britishEmpty", "Empty 24-hour clock"),
        show("oddMinute", "Odd minute"),
        show("midnight", "Midnight"),
        show("noon", "Noon"),
        show("seconds", "Imported seconds"),
        show("unreadable", "Invalid stored value"),
        show("pair", "Time range"),
        show("narrow", "Long label"),
        show("rightToLeft", "Right to left"),
        show("dialog", "Dialog"),
        show("lowInDialog", "Low in dialog"),
        show("form", "Form"),
        show("requiredForm", "Required form"),
        h.div
          .key("card")
          .class("grid w-full min-w-0 grid-cols-1 self-start gap-2")
          .children(
            Heading(h, { level: 3, children: ["In a card"] }),
            Card(h, {
              title: "Set the evening alarms",
              headingLevel: 3,
              children: [
                TimeInputExample(h, {
                  key: "card-british",
                  props: timeInputExamples.britishEmpty.props,
                }),
                TimeInputExample(h, {
                  key: "card-invalid",
                  props: timeInputExamples.unreadable.props,
                }),
              ],
            }),
          ),
      );
  },
});

export const showcase: Showcase = {
  group: "Forms",
  name: "Time input",
  component: TimeInputShowcase,
};
