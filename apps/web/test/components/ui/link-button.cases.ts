import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { chevronRight } from "../../../src/components/ui/icons/chevron-right.ts";
import { externalLink } from "../../../src/components/ui/icons/external-link.ts";
import { plus } from "../../../src/components/ui/icons/plus.ts";
import { LinkButton, linkButtonVariants } from "../../../src/components/ui/link-button.ts";
import { iconGlyphs } from "./icons.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({});

const model = Schema.Struct({});

const href = "#library-link-button";

export const LinkButtonExample = Html.component({
  name: "LinkButtonExample",
  props: Schema.Struct({
    label: Schema.String,
    href: Schema.String,
    variant: Schema.Literals(["primary", "secondary", "quiet"]),
    icon: Schema.optional(Schema.String),
    trailingIcon: Schema.optional(Schema.String),
    accessibleLabel: Schema.optional(Schema.String),
    newTab: Schema.optional(Schema.Boolean),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model,
  message: Message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { label, variant, accessibleLabel, newTab } = h.props;

    return h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
          h.div.children(
            LinkButton(h, {
              label,
              href: h.props.href,
              variant,
              accessibleLabel,
              newTab,
              icon: iconGlyphs.get(h.props.icon ?? ""),
              trailingIcon: iconGlyphs.get(h.props.trailingIcon ?? ""),
            }),
          ),
        ),
      );
  },
});

const plain = { label: "Open tasks", href, variant: "secondary" as const };

/** Link button props for the workbench, the story and tests. */
export const linkButtonExamples = {
  primary: { props: { ...plain, variant: "primary" } },
  secondary: { props: plain },
  quiet: { props: { ...plain, label: "See all lists", variant: "quiet" } },
  icons: {
    props: {
      ...plain,
      label: "Plan dinner",
      variant: "primary",
      icon: "plus",
      trailingIcon: "chevron-right",
    },
  },
  repeated: { props: { ...plain, label: "Open", accessibleLabel: "Open Tacos" } },
  newTab: {
    props: { ...plain, label: "Weather data", newTab: true, trailingIcon: "external-link" },
  },
  long: {
    props: {
      ...plain,
      label: "Open the slow-cooked chicken and vegetable casserole in next week’s meals",
      variant: "primary",
      icon: "plus",
      narrow: true,
    },
  },
  unbroken: { props: { ...plain, label: "Supercalifragilisticexpialidocioushousehold" } },
  narrow: {
    props: { ...plain, label: "Open the whole grocery list", variant: "quiet", narrow: true },
  },
} as const;

/** Link button states as cases. */
export const LinkButtonCases = Case.make(LinkButtonExample, linkButtonExamples);

/** Every variant of Link button, for the library overview. */
export const LinkButtonShowcase = Html.component({
  name: "LinkButtonShowcase",
  model,
  message: Message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const captions = { primary: "Open tasks", secondary: "Open meals", quiet: "See all lists" };

    return h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Variants",
        ...linkButtonVariants.map((variant) =>
          LinkButton(h, { key: variant, label: captions[variant], href, variant }),
        ),
      ),
      ShowcaseRow(
        h,
        "With icons",
        LinkButton(h, { label: "Plan dinner", href, variant: "primary", icon: plus }),
        LinkButton(h, { label: "Next week", href, trailingIcon: chevronRight }),
      ),
      ShowcaseRow(
        h,
        "Opens in a new tab",
        LinkButton(h, {
          label: "Weather data",
          href,
          newTab: true,
          trailingIcon: externalLink,
        }),
      ),
      ...linkButtonVariants.map((variant) =>
        ShowcaseRow(
          h,
          `Link beside a Button, ${variant}`,
          LinkButton(h, { label: captions[variant], href, variant }),
          Button(h, { label: captions[variant], variant }),
        ),
      ),
      ShowcaseRow(
        h,
        "Long, wrapped and unbroken labels in 320px",
        h.div.class("fd-showcase-narrow").children(
          LinkButton(h, { label: "OK", href }),
          LinkButton(h, {
            label: "Open the slow-cooked chicken and vegetable casserole in next week’s meals",
            href,
            variant: "primary",
            icon: plus,
          }),
          LinkButton(h, { label: "Supercalifragilisticexpialidocioushousehold", href }),
        ),
      ),
    );
  },
});

/** Link button's entry in the library overview. */
export const showcase: Showcase = {
  group: "Actions",
  name: "Link button",
  component: LinkButtonShowcase,
};
