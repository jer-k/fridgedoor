import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Avatar, type AvatarSize } from "../../../src/components/ui/avatar.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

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

const centered = { display: "flex", alignItems: "center", gap: "0.5rem", minWidth: "0" };

const people = [
  { name: "Kit Alvarez", color: "#ba5c46" },
  { name: "Mo Wu", color: "#3979a8" },
  { name: "Maya Williams", color: "#27634c" },
  { name: "نور حداد", color: "#8a4f9e" },
  { name: longName, color: "#b07a10" },
  { name: unbroken, color: "#ffff00" },
];

const named = <M>(
  h: Html.H<M>,
  options: { readonly name: string; readonly color?: string | undefined },
) =>
  h.span
    .key(options.name)
    .style({ ...centered, maxWidth: "100%" })
    .children(
      Avatar(h, { ...options, size: "small", decorative: true }),
      h.span.style({ minWidth: "0", overflowWrap: "anywhere" }).children(options.name),
    );

const wrappingRow = <M>(h: Html.H<M>) =>
  h.div
    .class("fd-showcase-narrow")
    .children(
      h.div
        .style({ display: "flex", flexWrap: "wrap", gap: "0.75rem", maxWidth: "100%" })
        .children(people.map((person) => named(h, person))),
    );

const sentence = <M>(h: Html.H<M>) =>
  h.p
    .style({ margin: "0" })
    .children(
      "This evening ",
      Avatar(h, { name: "Kit", color: "#ba5c46", size: "small", decorative: true }),
      " Kit sets the table.",
    );

export const AvatarExample = Html.component({
  name: "AvatarExample",
  props: Schema.Struct({
    name: Schema.String,
    color: Schema.optional(Schema.String),
    size: Schema.optional(Schema.Literals(["small", "medium"])),
    decorative: Schema.optional(Schema.Boolean),
    layout: Schema.optional(Schema.Literals(["alone", "beside", "text", "row"])),
  }),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { name, color, size, decorative, layout = "alone" } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        layout === "alone" && h.div.children(Avatar(h, { name, color, size, decorative })),
        layout === "beside" && named(h, { name, color }),
        layout === "text" && sentence(h),
        layout === "row" && wrappingRow(h),
      );
  },
});

const kit = { name: "Kit Alvarez", color: "#ba5c46" };

/** Avatar props for the workbench, the story and tests. */
export const avatarExamples = {
  medium: { props: kit },
  small: { props: { ...kit, size: "small" } },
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
  "in-text": { props: { ...kit, layout: "text" } },
  "wrapping-row": { props: { ...kit, layout: "row" } },
} as const;

/** Avatar states as cases. */
export const AvatarCases = Case.make(AvatarExample, avatarExamples);

const sizes: ReadonlyArray<AvatarSize> = ["medium", "small"];

/** Every size and state of Avatar, for the library overview. */
export const AvatarShowcase = Html.component({
  name: "AvatarShowcase",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("fd-showcase").children(
      sizes.map((size) =>
        ShowcaseRow(
          h,
          size === "medium" ? "Medium, any member color" : "Small, any member color",
          ...avatarColors.map((color) =>
            h.span.key(color).children(Avatar(h, { name: "Kit Alvarez", color, size })),
          ),
        ),
      ),
      ...sizes.map((size) =>
        ShowcaseRow(
          h,
          size === "medium" ? "Medium initials" : "Small initials",
          ...[
            "Kit",
            "Maya Williams",
            "Wren Miller",
            "李 王",
            "نور حداد",
            "कृष्ण शर्मा",
            "👩🏽‍🌾",
            " ",
          ].map((name) => h.span.key(name).children(Avatar(h, { name, color: "#3979a8", size }))),
          h.span.key("none").children(Avatar(h, { name: "Sam Lee", size })),
        ),
      ),
      ShowcaseRow(h, "Beside names in text", sentence(h)),
      ShowcaseRow(h, "Small beside names, wrapping in 320px", wrappingRow(h)),
    ),
});

/** Avatar's entry in the library overview. */
export const showcase: Showcase = { group: "Display", name: "Avatar", component: AvatarShowcase };
