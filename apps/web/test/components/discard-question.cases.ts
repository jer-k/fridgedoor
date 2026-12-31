import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DiscardQuestion } from "../../src/components/discard-question.ts";
import { Button } from "#components/ui/button";
import { Dialog } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";

export const DiscardQuestionExampleMessage = UiSchema.TaggedEnum({
  OpenedEditor: {},
  ChangedName: { value: Schema.String },
  RequestedClose: {},
  KeptEditing: {},
  DiscardedChanges: {},
  CancelledEditor: {},
  SubmittedEditor: {},
});

const Message = DiscardQuestionExampleMessage;

export const discardQuestionExampleProps = Schema.Struct({
  initialName: Schema.String,
  draftName: Schema.String,
  triggerLabel: Schema.String,
  unconfirmed: Schema.optionalKey(Schema.Boolean),
});

export const DiscardQuestionExample = Html.component({
  name: "DiscardQuestionExample",
  props: discardQuestionExampleProps,
  model: Schema.Struct({
    open: Schema.Boolean,
    asking: Schema.Boolean,
    savedName: Schema.String,
    draftName: Schema.String,
  }),
  message: Message,
}).make({
  init: ({ props }) => ({
    open: false,
    asking: false,
    savedName: props.initialName,
    draftName: props.draftName,
  }),
  update: {
    OpenedEditor: ($) => $.evolve({ open: true }),
    ChangedName: ($, { value }) => $.evolve({ draftName: value }),
    RequestedClose: ($) =>
      $.model.draftName === $.model.savedName
        ? $.evolve({ open: false })
        : $.evolve({ asking: true }),
    KeptEditing: ($) => $.evolve({ asking: false }),
    DiscardedChanges: ($) => $.evolve({ open: false, asking: false, draftName: $.model.savedName }),
    CancelledEditor: ($) => $.evolve({ open: false, asking: false, draftName: $.model.savedName }),
    SubmittedEditor: ($) => $.evolve({ open: false, asking: false, savedName: $.model.draftName }),
  },
  view: (h, { asking, draftName, open, savedName }) =>
    h.div.class("grid min-w-0 grid-cols-1 gap-3").children(
      h.p
        .class("m-0 min-w-0 text-body text-muted wrap-anywhere")
        .children("Saved name: ", h.strong.class("font-semibold text-ink").children(savedName)),
      Dialog(h, {
        id: h.id("rename-list"),
        open,
        title: "Rename list",
        trigger: (part) => Button(h, { label: h.props.triggerLabel, part }),
        onOpen: Message.OpenedEditor(),
        onClose: Message.RequestedClose(),
        onSubmit: Message.SubmittedEditor(),
        children: [
          Field(h, {
            key: "list-name",
            label: "List name",
            control: (field) =>
              Input(h, {
                field,
                value: draftName,
                onInput: (value) => Message.ChangedName({ value }),
              }),
          }),
          DiscardQuestion(h, {
            open: asking,
            unconfirmed: h.props.unconfirmed ?? false,
            onKeep: Message.KeptEditing(),
            onDiscard: Message.DiscardedChanges(),
          }),
        ],
        actions: () => [
          Button(h, { label: "Cancel", onPress: Message.CancelledEditor() }),
          Button(h, { label: "Save", variant: "primary", type: "submit" }),
        ],
      }),
    ),
});

export const DiscardQuestionCases = Case.make(DiscardQuestionExample, {
  unsaved: {
    props: {
      initialName: "Groceries",
      draftName: "Weekly groceries",
      triggerLabel: "Edit unsaved name",
    },
  },
  unconfirmed: {
    props: {
      initialName: "Weekend errands",
      draftName: "Saturday errands",
      triggerLabel: "Review unconfirmed save",
      unconfirmed: true,
    },
  },
});
