import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  ToastCases,
  ToastExample,
  toastExampleProps,
  toastKinds,
  ToastShowcase,
} from "./toast.cases.ts";

const ToastStory = Html.component({
  name: "ToastStory",
  props: Schema.Struct({
    ...toastExampleProps.fields,
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return ToastShowcase(h, {});

    const { gallery: _, ...props } = h.props;

    return ToastExample(h, { props });
  },
});

const gallery = { gallery: true };

const tones = fromCase(ToastCases.tones);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Toast",
  component: componentStory(ToastStory, { target: ToastExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["kind"])}:${String(args["rtl"])}`,
      presets: {
        Gallery: gallery,
        Playground: tones.args,
        Tones: tones.args,
        "Replaced by id": fromCase(ToastCases.saving).args,
        "Many at once": fromCase(ToastCases.many).args,
        "Long text": fromCase(ToastCases.long).args,
        "Over a dialog": fromCase(ToastCases.dialog).args,
        "Right to left": fromCase(ToastCases.rtl).args,
      },
    },
  },
  argTypes: {
    kind: { control: "select", options: toastKinds, if: example },
    rtl: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Toast: StoryObj = {};
