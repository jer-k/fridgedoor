import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import { eventChipExampleProps, EventChipCases, EventChipExample } from "./event-chip.cases.ts";

const examples = {
  "Timed event": fromCase(EventChipCases.timed).args,
  "All-day event": fromCase(EventChipCases["all-day"]).args,
  "Long title": fromCase(EventChipCases["long-title"]).args,
  "No marker": fromCase(EventChipCases["no-marker"]).args,
  "Right to left": fromCase(EventChipCases.rtl).args,
};

const EventChipStory = Html.component({
  name: "EventChipStory",
  props: Schema.Struct({
    title: Schema.optionalKey(eventChipExampleProps.fields.title),
    time: eventChipExampleProps.fields.time,
    colour: eventChipExampleProps.fields.colour,
    marker: eventChipExampleProps.fields.marker,
    inButton: Schema.optionalKey(eventChipExampleProps.fields.inButton),
    direction: Schema.optionalKey(eventChipExampleProps.fields.direction),
    inStory: eventChipExampleProps.fields.inStory,
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { title, inButton, direction, ...rest } = h.props;

    const renderGalleryExample = (label: string, props: typeof eventChipExampleProps.Type) =>
      h.section
        .key(label)
        .class("grid w-full max-w-72 min-w-0 grid-cols-1 gap-3 justify-self-center")
        .children(
          Heading(h, { level: 2, size: "subtitle", children: [label] }),
          EventChipExample(h, { key: label, props: { ...props, inStory: true } }),
        );

    if (title !== undefined && inButton !== undefined && direction !== undefined)
      return EventChipExample(h, {
        props: { ...rest, title, inButton, direction, inStory: true },
      });

    return h.div
      .class(
        "mx-auto grid w-full max-w-[93rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([label, props]) => renderGalleryExample(label, props)),
      );
  },
});

const gallery = {};

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Event Chip",
  component: componentStory(EventChipStory, { target: EventChipExample }),
  args: gallery,
  parameters: {
    controls: {
      include: ["preset", "title", "time", "colour", "marker", "inButton", "direction"],
    },
    effect: {
      key: (args) => String(args["preset"]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    title: { control: "text", if: example },
    time: { control: "text", if: example },
    colour: {
      name: "Calendar colour",
      control: "text",
      description: "A calendar colour in #rgb, #rgba, #rrggbb or #rrggbbaa format",
      if: example,
    },
    marker: { name: "Show marker", control: "boolean", if: example },
    inButton: { name: "Inside event button", control: "boolean", if: example },
    direction: { control: "inline-radio", options: ["ltr", "rtl"], if: example },
    inStory: { table: { disable: true } },
  },
};

export default meta;

export const EventChip: StoryObj = {};
