import { Context, Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { componentStory, type StoryComponent } from "../src/index.ts";

/** A counter's messages. */
export const CounterMessage = UiSchema.TaggedEnum({ ClickedCounter: {}, ClickedFail: {} });

/** A counter's events. */
export const CounterEvents = UiSchema.TaggedEnum({ Pressed: { count: Schema.Finite } });

/** The props of a counter. */
export const CounterProps = Schema.Struct({
  label: Schema.String,
  count: Schema.Finite,
});

/** A button that shows its props and reports presses. */
export const Counter = Html.component({
  name: "Counter",
  props: CounterProps,
  model: Schema.Void,
  message: CounterMessage,
  events: CounterEvents,
}).make({
  init: () => undefined,
  update: {
    ClickedCounter: ($) => $.emit(CounterEvents.Pressed({ count: $.props.count })),
    ClickedFail: () => {
      throw new Error("the counter broke");
    },
  },
  view: (h) =>
    h.div(
      h.button
        .on("click", CounterMessage.ClickedCounter())
        .children(`${h.props.label} ${h.props.count}`),
      h.button.on("click", CounterMessage.ClickedFail()).children(`Break ${h.props.label}`),
    ),
});

/** Two counters, `a` then `b`, sharing the props. */
export const CounterPair = Html.component({
  name: "CounterPair",
  props: CounterProps,
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) =>
    h.div(
      Counter(h, { key: "a", props: h.props }),
      Counter(h, { key: "b", props: { ...h.props, label: `${h.props.label} b` } }),
    ),
});

/** A greeting a story's Layer provides. */
export class Greeting extends Context.Service<Greeting, { readonly text: string }>()(
  "@fridgedoor/storybook-effect-ui/test/Greeting",
) {}

/** A counter story that needs a `Greeting` to mount and labels itself with it. */
export const greetedCounter: StoryComponent<typeof CounterProps.Type> = {
  ...componentStory(Counter),
  mount: (props, env, container) =>
    Effect.gen(function* () {
      const greeting = yield* Greeting;

      return yield* componentStory(Counter).mount(
        { ...props, label: greeting.text },
        env,
        container,
      );
    }),
};

/** The counter as a story component. */
export const counterStory = componentStory(Counter);
