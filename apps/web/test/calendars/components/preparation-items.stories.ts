import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import {
  PreparationItemsCases,
  PreparationItemsExample,
  preparationItemsExampleProps,
} from "./preparation-items.cases.ts";

const examples = {
  "Calendar inline": fromCase(PreparationItemsCases["calendar-inline"]).args,
  "Today dialog": fromCase(PreparationItemsCases["today-dialog"]).args,
  Completed: fromCase(PreparationItemsCases.completed).args,
  Empty: fromCase(PreparationItemsCases.empty).args,
  Loading: fromCase(PreparationItemsCases.loading).args,
  Unavailable: fromCase(PreparationItemsCases.unavailable).args,
  "Lost reply and recovery": fromCase(PreparationItemsCases["lost-reply"]).args,
  "Read only": fromCase(PreparationItemsCases["read-only"]).args,
};

const PreparationItemsStory = Html.component({
  name: "PreparationItemsStory",
  props: Schema.Struct({
    ...preparationItemsExampleProps.fields,
    checklist: Schema.optionalKey(preparationItemsExampleProps.fields.checklist),
    members: Schema.optionalKey(preparationItemsExampleProps.fields.members),
    timeZone: Schema.optionalKey(preparationItemsExampleProps.fields.timeZone),
    canComplete: Schema.optionalKey(preparationItemsExampleProps.fields.canComplete),
    waiting: Schema.optionalKey(preparationItemsExampleProps.fields.waiting),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, ...props } = h.props;

    if (gallery !== true)
      return PreparationItemsExample(h, {
        props: {
          checklist: props.checklist ?? null,
          members: props.members ?? [],
          timeZone: props.timeZone ?? "America/Los_Angeles",
          canComplete: props.canComplete ?? false,
          waiting: props.waiting ?? false,
          ...props,
        },
      });

    return h.div
      .class(
        "mx-auto grid w-full max-w-[90rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, example]) =>
          h.section
            .key(title)
            .class("grid w-full min-w-0 grid-cols-1 gap-3")
            .attr("aria-label", title)
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              PreparationItemsExample(h, { key: title, props: example }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Preparation Items",
  component: componentStory(PreparationItemsStory, { target: PreparationItemsExample }),
  args: gallery,
  parameters: {
    controls: {
      include: [
        "preset",
        "checklist",
        "members",
        "timeZone",
        "canComplete",
        "waiting",
        "readOnly",
        "missing",
        "taskBoardHref",
        "unlink",
        "completion",
      ],
    },
    effect: {
      globalArgs: { readingDistance: "density" },
      key: (args) => JSON.stringify(args),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    checklist: { control: "object", if: individual },
    members: { control: "object", if: individual },
    timeZone: { control: "text", if: individual },
    canComplete: { name: "Can complete", control: "boolean", if: individual },
    waiting: { control: "boolean", if: individual },
    readOnly: { name: "Read only", control: "boolean", if: individual },
    missing: {
      control: "select",
      options: ["loading", "failed", "departed", "unavailable"],
      if: individual,
    },
    taskBoardHref: { name: "Tasks link", control: "text", if: individual },
    unlink: { control: "object", if: individual },
    completion: {
      name: "Completion result",
      control: "inline-radio",
      options: ["confirmed", "lost-reply"],
      if: individual,
    },
    readingDistance: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const PreparationItems: StoryObj = {};
