import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar, type AvatarOptions, type AvatarSize } from "../../../src/components/ui/avatar.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";
import avatarPhoto from "./avatar-fixture.svg";

/** Member colors for the examples, from deep to pale. */
export const avatarColors = [
  "#000000",
  "#ba5c46",
  "#3979a8",
  "#27634c",
  "#0000ff",
  "#ffff00",
  "#ffffff",
];

const longName = "Alexandria Catherine Montgomery-Featherstonehaugh";

const unbroken = "Supercalifragilisticexpialidocioushousehold";

const brokenImage = "data:image/png;base64,";

const kit = { name: "Kit Alvarez", color: "#ba5c46" };

const people = [
  { name: "Mo Wu", color: "#3979a8" },
  { name: "Maya Williams", color: "#27634c" },
  { name: "نور حداد", color: "#8a4f9e" },
  { name: longName, color: "#b07a10" },
  { name: unbroken, color: "#ffff00" },
];

const named = <M>(h: Html.H<M>, options: AvatarOptions) =>
  h.span
    .class("flex min-w-0 max-w-full items-center gap-2")
    .children(
      Avatar(h, { ...options, size: "small", decorative: true }),
      h.span.class("min-w-0 wrap-anywhere").children(options.name),
    );

const wrappingRow = <M>(h: Html.H<M>, first: AvatarOptions = kit) =>
  h.div
    .class("flex w-full max-w-80 flex-wrap gap-3")
    .children(
      named(h, first).key("first"),
      ...people.map((person) => named(h, person).key(person.name)),
    );

const sentence = <M>(h: Html.H<M>, person: AvatarOptions = { ...kit, name: "Kit" }) =>
  h.p
    .class("m-0")
    .children(
      "This evening ",
      Avatar(h, { ...person, size: "small", decorative: true }),
      " ",
      person.name,
      " sets the table.",
    );

export const AvatarExample = Html.component({
  name: "AvatarExample",
  props: Schema.Struct({
    name: Schema.optional(Schema.String),
    color: Schema.optional(Schema.String),
    src: Schema.optional(Schema.String),
    size: Schema.optional(Schema.Literals(["small", "medium"])),
    decorative: Schema.optional(Schema.Boolean),
    layout: Schema.optional(Schema.Literals(["alone", "beside", "text", "row"])),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const {
      name = "Kit Alvarez",
      color,
      src,
      size,
      decorative,
      layout = "alone",
      gallery,
    } = h.props;

    if (gallery === true) return avatarGallery(h);

    return h.div
      .class("fd-showcase p-4 text-body")
      .children(
        layout === "alone" && h.div.children(Avatar(h, { name, color, src, size, decorative })),
        layout === "beside" && named(h, { name, color, src }),
        layout === "text" && sentence(h, { name, color, src }),
        layout === "row" && wrappingRow(h, { name, color, src }),
      );
  },
});

export const avatarExamples = {
  gallery: { props: { gallery: true } },
  medium: { props: kit },
  "deep-color": { props: { ...kit, color: "#000" } },
  "pale-color": { props: { ...kit, color: "#fff" } },
  small: { props: { ...kit, size: "small" } },
  image: { props: { name: "Jun Park", color: "#ba5c46", src: avatarPhoto } },
  "broken-image": {
    props: { name: "Mina Walker", color: "#27634c", src: brokenImage },
  },
  "one-initial": { props: { name: "Kit", color: "#3979a8" } },
  wide: { props: { name: "Maya Williams", color: "#27634c", size: "small" } },
  "non-latin": { props: { name: "نور حداد", color: "#8a4f9e" } },
  emoji: { props: { name: "👩🏽‍🌾", color: "#27634c" } },
  "no-color": { props: { name: "Sam Lee" } },
  "invalid-color": { props: { name: "Sam Lee", color: "tomato" } },
  "empty-name": { props: { name: " ", color: "" } },
  "beside-name": { props: { ...kit, layout: "beside" } },
  long: { props: { name: longName, color: "#b07a10", layout: "beside" } },
  unbroken: { props: { name: unbroken, color: "#ffff00", layout: "beside" } },
  "in-text": { props: { ...kit, name: "Kit", layout: "text" } },
  "wrapping-row": { props: { ...kit, layout: "row" } },
} as const;

export const AvatarCases = Case.make(AvatarExample, avatarExamples);

const sizes: ReadonlyArray<AvatarSize> = ["medium", "small"];

const initials = [
  "Kit",
  "Maya Williams",
  "Wren Miller",
  "李 王",
  "نور حداد",
  "कृष्ण शर्मा",
  "👩🏽‍🌾",
  " ",
];

const pair = <M>(h: Html.H<M>, options: AvatarOptions) =>
  h.span
    .class("inline-flex items-center gap-2")
    .children(...sizes.map((size) => Avatar(h, { ...options, size })));

const avatarGallery = <M>(h: Html.H<M>) =>
  h.div.class("fd-showcase mx-auto box-border w-full max-w-[56em] p-4 text-body sm:p-6").children(
    ShowcaseRow(
      h,
      "Sizes",
      ...sizes.map((size) =>
        h.span
          .key(size)
          .class("inline-flex items-center gap-2")
          .children(
            Avatar(h, { ...kit, size }),
            h.span.children(size === "medium" ? "Medium" : "Small"),
          ),
      ),
    ),
    ShowcaseRow(
      h,
      "Member colors",
      ...avatarColors.map((color) => pair(h, { ...kit, color }).key(color)),
    ),
    ShowcaseRow(
      h,
      "Images",
      h.span
        .class("inline-grid justify-items-start gap-2")
        .children(
          h.span.class("text-caption text-muted").children("Photo"),
          pair(h, avatarExamples.image.props),
        ),
      h.span
        .class("inline-grid justify-items-start gap-2")
        .children(
          h.span.class("text-caption text-muted").children("Image unavailable"),
          pair(h, avatarExamples["broken-image"].props),
        ),
    ),
    ShowcaseRow(
      h,
      "Initials and scripts",
      ...initials.map((name) => pair(h, { name, color: "#3979a8" }).key(name)),
    ),
    ShowcaseRow(
      h,
      "Fallbacks",
      ...[
        { label: "No color", sample: avatarExamples["no-color"] },
        { label: "Invalid color", sample: avatarExamples["invalid-color"] },
        { label: "Empty name", sample: avatarExamples["empty-name"] },
      ].map(({ label, sample }) =>
        h.span
          .key(label)
          .class("inline-grid justify-items-start gap-2")
          .children(h.span.class("text-caption text-muted").children(label), pair(h, sample.props)),
      ),
    ),
    ShowcaseRow(h, "In text", sentence(h)),
    ShowcaseRow(h, "Beside names and wrapping at 320px", wrappingRow(h)),
  );

export const AvatarShowcase = Html.component({
  name: "AvatarShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: avatarGallery,
});

export const showcase: Showcase = { group: "Display", name: "Avatar", component: AvatarShowcase };
