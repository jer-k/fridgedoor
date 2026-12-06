import { componentStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

const CounterProps = Schema.Struct({ label: Schema.String, count: Schema.Finite });

const CounterMessage = UiSchema.TaggedEnum({ ClickedCounter: {} });

const CounterEvents = UiSchema.TaggedEnum({ Pressed: { count: Schema.Finite } });

const Counter = Html.component({
  name: "Counter",
  props: CounterProps,
  model: Schema.Void,
  message: CounterMessage,
  events: CounterEvents,
}).make({
  init: () => undefined,
  update: {
    ClickedCounter: ($) => $.emit(CounterEvents.Pressed({ count: $.props.count })),
  },
  view: (h) =>
    h.button
      .on("click", CounterMessage.ClickedCounter())
      .children(`${h.props.label} ${h.props.count}`),
});

const meta: Meta<typeof CounterProps.Type> = {
  title: "Counter",
  component: componentStory(Counter),
  args: { label: "Count", count: 0 },
};

export default meta;

export const Default: StoryObj<typeof CounterProps.Type> = {};
