import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import type { Component } from "effect/ui";
import { MemberAvatarCases } from "./member-avatar.cases.ts";

const standalone = fromCase(MemberAvatarCases.standalone);

type Args = Component.Props<typeof standalone.component>;

const meta: Meta<Args> = {
  title: "App/Member avatar",
  component: componentStory(standalone.component),
  args: { ...standalone.args, decorative: false },
  parameters: {
    effect: {
      presets: {
        Standalone: standalone.args,
        "Beside a name": fromCase(MemberAvatarCases["with-name"]).args,
        "Single-word name": { ...fromCase(MemberAvatarCases.wall).args, density: undefined },
        Fallback: fromCase(MemberAvatarCases.fallback).args,
      },
    },
  },
  argTypes: {
    name: { control: "text" },
    colour: { control: "text", description: "Three- or six-digit hex colour." },
    decorative: { control: "boolean", description: "Show the name alongside the avatar." },
    size: {
      control: "inline-radio",
      options: ["inherit", "compact", "touch", "wall"],
      mapping: { inherit: undefined },
      description: "Inherit follows the Density toolbar.",
    },
    density: { table: { disable: true }, control: false },
  },
};

export default meta;

/** A household member marker with editable name, colour and size. */
export const MemberAvatar: StoryObj<Args> = { name: "Member avatar" };
