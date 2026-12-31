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
  ReadOutageCases,
  ReadOutageExample,
  readOutageExampleProps,
} from "./read-outage-notice.cases.ts";

const examples = {
  "Connection lost": fromCase(ReadOutageCases["connection-lost"]).args,
  "Refresh failed yesterday": {
    report: fromCase(ReadOutageCases["yesterday-on-wall"]).args.report,
  },
  "Retry and recovery": fromCase(ReadOutageCases["retry-and-recovery"]).args,
  "Up to date": fromCase(ReadOutageCases["up-to-date"]).args,
};

const ReadOutageStory = Html.component({
  name: "ReadOutageStory",
  props: Schema.Struct({
    ...readOutageExampleProps.fields,
    report: Schema.optionalKey(readOutageExampleProps.fields.report),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, report, ...props } = h.props;

    if (!gallery)
      return h.div
        .class("mx-auto w-full max-w-[40rem] min-w-0")
        .children(ReadOutageExample(h, { props: { ...props, report: report ?? null } }));

    return h.div
      .class(
        "mx-auto grid w-full max-w-[80rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,30rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, example]) =>
          h.section
            .key(title)
            .class("grid min-w-0 gap-3")
            .attr("aria-label", title)
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              ReadOutageExample(h, { key: title, props: example }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Read Outage Notice",
  component: componentStory(ReadOutageStory, { target: ReadOutageExample }),
  args: { preset: "Gallery", ...gallery },
  parameters: {
    controls: { include: ["preset", "report", "retryFailsOnce"] },
    effect: {
      presets: { Gallery: gallery, ...examples },
      key: (args) => JSON.stringify(args),
    },
  },
  argTypes: {
    report: { control: "object", if: individual },
    retryFailsOnce: { name: "First retry fails", control: "boolean", if: individual },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const ReadOutageNotice: StoryObj = {};
