import { componentStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DemoScreensaver } from "../../src/display/demo-screensaver.ts";

const Message = UiSchema.TaggedEnum({ ClickedWake: {}, ClickedShow: {} });

const Preview = Html.component({
  name: "DemoScreensaverPreview",
  props: Schema.Struct({
    slideSeconds: Schema.Int.check(Schema.isBetween({ minimum: 10, maximum: 120 })),
  }),
  model: Schema.Boolean,
  message: Message,
  restore: false,
}).make({
  init: () => true,
  update: {
    ClickedWake: () => false,
    ClickedShow: () => true,
  },
  view: (h, showing) =>
    h.div
      .style({
        contain: "paint",
        minBlockSize: "min(70dvh, 40rem)",
        display: "grid",
        placeItems: "center",
      })
      .children(
        showing
          ? DemoScreensaver(h, {
              props: h.props,
              slots: {
                wake: h.button
                  .class("demo-screensaver-wake")
                  .attr("type", "button")
                  .on("click", Message.ClickedWake())
                  .children(h.span("Wake display")),
              },
            })
          : h.button
              .attr("type", "button")
              .on("click", Message.ClickedShow())
              .children("Show slideshow"),
      ),
});

const meta: Meta<typeof Preview.props.Type> = {
  title: "Display/Demo slideshow",
  component: componentStory(Preview),
  args: { slideSeconds: 10 },
  argTypes: { slideSeconds: { control: { type: "number", min: 10, max: 120, step: 1 } } },
};

export default meta;

export const Slideshow: StoryObj<typeof Preview.props.Type> = {};
