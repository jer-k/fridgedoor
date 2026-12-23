import { Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Badge, badgeTones } from "../../../src/components/ui/badge.ts";
import { check } from "../../../src/components/ui/icons/check.ts";
import { circleAlert } from "../../../src/components/ui/icons/circle-alert.ts";
import { clock } from "../../../src/components/ui/icons/clock.ts";
import { info } from "../../../src/components/ui/icons/info.ts";
import { iconGlyphs } from "./icons.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({});

const longLabel = "Waiting for someone to put the recycling bins back beside the garage";

const unbrokenLabel = "Supercalifragilisticexpialidocioushouseholdchores";

export const BadgeExample = Html.component({
  name: "BadgeExample",
  props: Schema.Struct({
    label: Schema.String,
    tone: Schema.optional(Schema.Literals(["neutral", "accent", "warning", "danger"])),
    icon: Schema.optional(Schema.String),
    narrow: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class("fd-showcase")
      .style({ padding: "1rem" })
      .children(
        h.div.class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
          h.div.children(
            Badge(h, {
              label: h.props.label,
              tone: h.props.tone,
              icon: iconGlyphs.get(h.props.icon ?? ""),
            }),
          ),
        ),
      ),
});

/** Badge props for the workbench, the story and tests. */
export const badgeExamples = {
  neutral: { props: { label: "Weekly" } },
  accent: { props: { label: "Done", tone: "accent" } },
  warning: { props: { label: "Late", tone: "warning", icon: "clock" } },
  danger: { props: { label: "Failed", tone: "danger", icon: "circle-alert" } },
  count: { props: { label: "12 left" } },
  long: { props: { label: longLabel, tone: "warning", icon: "clock", narrow: true } },
  unbroken: { props: { label: unbrokenLabel, tone: "danger", narrow: true } },
} as const;

/** Badge states as cases. */
export const BadgeCases = Case.make(BadgeExample, badgeExamples);

const toneExamples = {
  neutral: { label: "Weekly", icon: info },
  accent: { label: "Done", icon: check },
  warning: { label: "Late", icon: clock },
  danger: { label: "Overdue", icon: circleAlert },
};

const beside = <M>(h: Html.H<M>, title: string, badge: View.Input<M, never>) =>
  h.div
    .style({ display: "flex", alignItems: "center", gap: "0.75rem", alignSelf: "stretch" })
    .children(h.span.style({ flex: "1 1 auto", minInlineSize: "0" }).children(title), badge);

/** Every tone and size of label of Badge, for the library overview. */
export const BadgeShowcase = Html.component({
  name: "BadgeShowcase",
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Tones",
        ...badgeTones.map((tone) => Badge(h, { label: toneExamples[tone].label, tone })),
      ),
      ShowcaseRow(
        h,
        "With icons",
        ...badgeTones.map((tone) => Badge(h, { ...toneExamples[tone], tone })),
      ),
      ShowcaseRow(h, "Count", Badge(h, { label: "3" }), Badge(h, { label: "128 items" })),
      ShowcaseRow(
        h,
        "In a wrapping row",
        h.div
          .class("fd-showcase-narrow")
          .style({ flexDirection: "row", flexWrap: "wrap" })
          .children(
            Badge(h, { label: "Every week" }),
            Badge(h, { label: "Morning" }),
            Badge(h, { label: "Kit's turn", tone: "accent" }),
            Badge(h, { label: "Needs review", tone: "warning", icon: clock }),
            Badge(h, { label: "Sync failed", tone: "danger", icon: circleAlert }),
            Badge(h, { label: "2 stars" }),
          ),
      ),
      ShowcaseRow(
        h,
        "Beside long text and long labels in 320px",
        h.div
          .class("fd-showcase-narrow")
          .children(
            beside(
              h,
              "Take the recycling and garden waste bins out to the front kerb",
              Badge(h, { label: "Needs review", tone: "warning" }),
            ),
            beside(
              h,
              "Set the table",
              Badge(h, { label: longLabel, tone: "warning", icon: clock }),
            ),
            Badge(h, { label: longLabel, tone: "accent" }),
            Badge(h, { label: unbrokenLabel, tone: "danger", icon: circleAlert }),
          ),
      ),
    ),
});

/** Badge's entry in the library overview. */
export const showcase: Showcase = { group: "Feedback", name: "Badge", component: BadgeShowcase };
