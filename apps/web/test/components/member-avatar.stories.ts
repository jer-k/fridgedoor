import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import { MemberAvatarCases, MemberAvatarExample } from "./member-avatar.cases.ts";

const examples = {
  Standalone: fromCase(MemberAvatarCases.standalone).args,
  "Beside a name": fromCase(MemberAvatarCases["with-name"]).args,
  Compact: fromCase(MemberAvatarCases.compact).args,
  Touch: fromCase(MemberAvatarCases.touch).args,
  "Explicit wall": fromCase(MemberAvatarCases["explicit-wall"]).args,
  "Inherited wall": fromCase(MemberAvatarCases.wall).args,
  "Unspaced name": fromCase(MemberAvatarCases["unspaced-name"]).args,
  Emoji: fromCase(MemberAvatarCases.emoji).args,
  Fallback: fromCase(MemberAvatarCases.fallback).args,
  "Deep colour": fromCase(MemberAvatarCases["deep-colour"]).args,
  "Pale colour": fromCase(MemberAvatarCases["pale-colour"]).args,
};

const MemberAvatarStory = Html.component({
  name: "MemberAvatarStory",
  props: Schema.Struct({
    name: Schema.optionalKey(Schema.String),
    colour: Schema.optionalKey(Schema.String),
    size: Schema.optionalKey(Schema.Literals(["compact", "touch", "wall"])),
    decorative: Schema.optionalKey(Schema.Boolean),
    density: Schema.optionalKey(Schema.Literal("wall")),
    gallery: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (!h.props.gallery) {
      const { gallery: _, ...props } = h.props;

      return MemberAvatarExample(h, {
        props: {
          name: props.name ?? "Celia Vale",
          colour: props.colour ?? "#ba5c46",
          ...props,
        },
      });
    }

    return h.div
      .class(
        "mx-auto grid w-full max-w-[75rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, props]) =>
          h.div
            .key(title)
            .class("grid min-w-0 grid-cols-1 justify-items-start gap-3")
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              MemberAvatarExample(h, { key: title, props }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const individual = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Member Avatar",
  component: componentStory(MemberAvatarStory, { target: MemberAvatarExample }),
  args: gallery,
  parameters: {
    controls: { include: ["preset", "name", "colour", "decorative", "size"] },
    effect: {
      key: (args) => String(args["preset"]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    name: { control: "text", if: individual },
    colour: {
      control: "text",
      description: "Three- or six-digit hex colour.",
      if: individual,
    },
    decorative: {
      control: "boolean",
      description: "Show the name alongside the avatar.",
      if: individual,
    },
    size: {
      control: "inline-radio",
      options: ["inherit", "compact", "touch", "wall"],
      mapping: { inherit: undefined },
      description: "Inherit follows the Density toolbar.",
      if: individual,
    },
    density: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const MemberAvatar: StoryObj = {};
