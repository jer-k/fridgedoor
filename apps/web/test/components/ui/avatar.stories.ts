import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { expect, waitFor, within } from "storybook/test";
import { AvatarCases, avatarExamples } from "./avatar.cases.ts";

const gallery = fromCase(AvatarCases.gallery);

const medium = fromCase(AvatarCases.medium);

const meta: Meta = {
  title: "App/Components/UI/Avatar",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: { ...medium.args, size: "medium", decorative: false, layout: "alone" },
        Small: { ...fromCase(AvatarCases.small).args, layout: "alone" },
        Image: { ...fromCase(AvatarCases.image).args, layout: "alone" },
        "Broken image fallback": {
          ...fromCase(AvatarCases["broken-image"]).args,
          layout: "alone",
        },
        "Beside a name": fromCase(AvatarCases["beside-name"]).args,
        "Non-Latin name": { ...fromCase(AvatarCases["non-latin"]).args, layout: "alone" },
        Emoji: { ...fromCase(AvatarCases.emoji).args, layout: "alone" },
        "In text": fromCase(AvatarCases["in-text"]).args,
        "Wrapping row": fromCase(AvatarCases["wrapping-row"]).args,
        "Long name": fromCase(AvatarCases.long).args,
      },
    },
  },
  argTypes: {
    name: { control: "text", if: { arg: "preset", neq: "Gallery" } },
    color: {
      control: "text",
      description: "Three or six digit hex color.",
      if: { arg: "preset", neq: "Gallery" },
    },
    src: {
      control: "text",
      description: "Image URL. Empty or failed images fall back to initials.",
      if: { arg: "preset", neq: "Gallery" },
    },
    size: {
      control: "inline-radio",
      options: ["small", "medium"],
      if: { arg: "layout", eq: "alone" },
    },
    decorative: { control: "boolean", if: { arg: "layout", eq: "alone" } },
    layout: {
      control: "select",
      options: ["alone", "beside", "text", "row"],
      if: { arg: "preset", neq: "Gallery" },
    },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Avatar: StoryObj = {
  play: async ({ args, canvasElement }) => {
    if (args["gallery"] !== true) return;

    const canvas = within(canvasElement);
    const photos = await canvas.findAllByRole("img", { name: avatarExamples.image.props.name });

    const fallbacks = canvas.getAllByRole("img", {
      name: avatarExamples["broken-image"].props.name,
    });

    await expect(photos).toHaveLength(2);
    await expect(fallbacks).toHaveLength(2);

    for (const avatar of photos) {
      await waitFor(() => expect(avatar.querySelector("img")?.naturalWidth).toBeGreaterThan(0));
      const image = avatar.querySelector("img");

      await expect(image).toHaveStyle({ objectFit: "cover" });
      await expect(image?.clientWidth).toBe(avatar.clientWidth);
      await expect(image?.clientHeight).toBe(avatar.clientHeight);
      await expect(avatar).toHaveTextContent(/^$/);
    }

    for (const avatar of fallbacks) {
      await expect(avatar).toHaveTextContent("MW");
      await expect(avatar.querySelector("img")).toBeNull();
    }
  },
};
