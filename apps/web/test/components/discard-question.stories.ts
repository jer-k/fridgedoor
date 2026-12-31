import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Card } from "#components/ui/card";
import {
  discardQuestionExampleProps,
  DiscardQuestionCases,
  DiscardQuestionExample,
} from "./discard-question.cases.ts";

const examples = {
  "Unsaved changes": fromCase(DiscardQuestionCases.unsaved).args,
  "Save unconfirmed": fromCase(DiscardQuestionCases.unconfirmed).args,
};

const DiscardQuestionStory = Html.component({
  name: "DiscardQuestionStory",
  props: Schema.Struct({
    ...discardQuestionExampleProps.fields,
    initialName: Schema.optionalKey(discardQuestionExampleProps.fields.initialName),
    draftName: Schema.optionalKey(discardQuestionExampleProps.fields.draftName),
    triggerLabel: Schema.optionalKey(discardQuestionExampleProps.fields.triggerLabel),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, ...props } = h.props;

    if (!gallery)
      return h.div.class("mx-auto w-full max-w-120 min-w-0").children(
        DiscardQuestionExample(h, {
          props: { ...examples["Unsaved changes"], ...props },
        }),
      );

    return h.div
      .class(
        "mx-auto grid w-full max-w-[64rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, example]) =>
          Card(h, {
            title,
            children: [DiscardQuestionExample(h, { key: title, props: example })],
          }),
        ),
      );
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Discard Question",
  component: componentStory(DiscardQuestionStory, { target: DiscardQuestionExample }),
  args: gallery,
  parameters: {
    controls: {
      include: ["preset", "initialName", "draftName", "triggerLabel", "unconfirmed"],
    },
    effect: {
      key: (args) =>
        JSON.stringify([
          args["preset"],
          args["initialName"],
          args["draftName"],
          args["triggerLabel"],
          args["unconfirmed"],
        ]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    initialName: { name: "Saved name", control: "text", if: example },
    draftName: { name: "Draft name", control: "text", if: example },
    triggerLabel: { name: "Open button label", control: "text", if: example },
    unconfirmed: { name: "Save unconfirmed", control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const DiscardQuestion: StoryObj = {};
