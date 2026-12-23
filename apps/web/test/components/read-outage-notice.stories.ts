import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { ReadOutageCases } from "./read-outage-notice.cases.ts";

const phone = fromCase(ReadOutageCases["connection-lost"]);

const wall = fromCase(ReadOutageCases["yesterday-on-wall"]);

type Args = Component.Props<typeof phone.component>;

const meta: Meta<Args> = {
  title: "App/Read outage notice",
  component: componentStory(phone.component),
  args: phone.args,
  parameters: {
    effect: {
      presets: { "Connection lost": phone.args, "Refresh failed yesterday": wall.args },
      key: ({ density }) => density,
    },
  },
};

export default meta;

export const OutageNotice: StoryObj<Args> = { name: "Read outage notice" };
