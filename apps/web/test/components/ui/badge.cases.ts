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

export const collectionLabel = "RecyclingCollections";

export const BadgeExample = Html.component({
  name: "BadgeExample",
  props: Schema.Struct({
    label: Schema.optional(Schema.String),
    tone: Schema.optional(Schema.Literals(["neutral", "accent", "warning", "danger"])),
    icon: Schema.optional(Schema.String),
    narrow: Schema.optional(Schema.Boolean),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    if (h.props.gallery === true) return badgeGallery(h);

    return h.div.class("fd-showcase p-4").children(
      h.div.class(h.props.narrow === true ? "fd-showcase-narrow" : "fd-showcase-row").children(
        h.div.children(
          Badge(h, {
            label: h.props.label ?? "Late",
            tone: h.props.tone,
            icon: iconGlyphs.get(h.props.icon ?? ""),
          }),
        ),
      ),
    );
  },
});

export const badgeExamples = {
  gallery: { props: { gallery: true } },
  neutral: { props: { label: "Weekly" } },
  accent: { props: { label: "Done", tone: "accent" } },
  warning: { props: { label: "Late", tone: "warning", icon: "clock" } },
  danger: { props: { label: "Failed", tone: "danger", icon: "circle-alert" } },
  count: { props: { label: "12 left" } },
  long: { props: { label: longLabel, tone: "warning", icon: "clock", narrow: true } },
  unbroken: { props: { label: unbrokenLabel, tone: "danger", narrow: true } },
} as const;

export const BadgeCases = Case.make(BadgeExample, badgeExamples);

const toneExamples = {
  neutral: { label: "Weekly", icon: info },
  accent: { label: "Done", icon: check },
  warning: { label: "Late", icon: clock },
  danger: { label: "Overdue", icon: circleAlert },
};

const beside = <M>(h: Html.H<M>, title: string, badge: View.Input<M, never>) =>
  h.div
    .class("flex flex-col self-stretch items-start gap-3 @3xs:flex-row @3xs:items-center")
    .children(h.span.class("min-w-0 flex-auto").children(title), badge);

const badgeGallery = <M>(h: Html.H<M>) =>
  h.div
    .class("fd-showcase mx-auto box-border w-full max-w-5xl p-4 text-body sm:p-6")
    .children(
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
      ShowcaseRow(h, "Counts", Badge(h, { label: "3" }), Badge(h, { label: "128 items" })),
      ShowcaseRow(
        h,
        "Wrapping row",
        h.div
          .class("flex w-full max-w-80 flex-wrap gap-3")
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
        "Beside other text",
        h.div
          .class("@container flex w-full max-w-80 flex-col items-start gap-3")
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
          ),
      ),
      ShowcaseRow(
        h,
        "Long and unbroken labels",
        h.div
          .class("flex w-full max-w-80 flex-col items-start gap-3")
          .children(
            Badge(h, { label: longLabel, tone: "accent" }),
            Badge(h, { label: unbrokenLabel, tone: "danger", icon: circleAlert }),
            h.div
              .class("w-full max-w-36")
              .children(Badge(h, { label: collectionLabel, icon: clock })),
          ),
      ),
    );

export const BadgeShowcase = Html.component({
  name: "BadgeShowcase",
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: {},
  view: badgeGallery,
});

export const showcase: Showcase = { group: "Feedback", name: "Badge", component: BadgeShowcase };
