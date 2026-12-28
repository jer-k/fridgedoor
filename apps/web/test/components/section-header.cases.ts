import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { SectionHeader } from "../../src/components/section-header.ts";
import { Button } from "../../src/components/ui/button.ts";
import { chevronDown } from "../../src/components/ui/icons/chevron-down.ts";
import { chevronUp } from "../../src/components/ui/icons/chevron-up.ts";

const props = Schema.Struct({
  title: Schema.String,
  level: Schema.Literals([1, 2, 3, 4, 5, 6]),
  secondary: Schema.optionalKey(Schema.String),
  showAction: Schema.Boolean,
  direction: Schema.Literals(["ltr", "rtl"]),
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
});

/** A household list with an optional control owned by the list. */
export const SectionHeaderExample = Html.component({
  name: "SectionHeaderExample",
  props,
  model: Schema.Boolean,
  message: Schema.Literal("ToggledCompletedChores"),
}).make({
  init: () => false,
  update: ($) => !$.model,
  view: (h, expanded) => {
    const { direction, density, showAction, ...heading } = h.props;

    return h.section
      .attrs({
        "aria-labelledby": "chore-section-title",
        "data-density": density,
        dir: direction,
      })
      .style({ padding: "1rem" })
      .children(
        SectionHeader(h, {
          ...heading,
          headingId: "chore-section-title",
          action: showAction
            ? Button(h, {
                label: direction === "rtl" ? "المهام المكتملة" : "Completed chores",
                icon: expanded ? chevronUp : chevronDown,
                expanded,
                controls: "completed-chores",
                onPress: "ToggledCompletedChores",
              })
            : undefined,
        }),
        showAction
          ? h.ul
              .id("completed-chores")
              .attr("hidden", expanded ? undefined : "")
              .children(h.li(direction === "rtl" ? "سقي الأعشاب" : "Water the herbs"))
          : null,
      );
  },
});

/** Props shared by the workbench cases and HTML scenes. */
export const sectionHeaderFixtures = {
  chores: {
    title: "Chores",
    level: 2,
    secondary: "0 chores remaining",
    showAction: true,
    direction: "ltr",
  },
  titleOnly: { title: "Morning", level: 3, showAction: false, direction: "ltr" },
} satisfies Record<string, typeof props.Type>;

const { chores, titleOnly } = sectionHeaderFixtures;

/** Cases shared by the workbench, Storybook and tests. */
export const SectionHeaderCases = Case.make(SectionHeaderExample, {
  chores: { props: chores },
  "title-only": { props: titleOnly },
  "long-heading": {
    props: {
      ...chores,
      title: "Chores for the long weekend",
      secondary: "Ready for the next school day",
    },
  },
  rtl: {
    props: { ...chores, title: "مهام اليوم", secondary: "لا توجد مهام متبقية", direction: "rtl" },
  },
  wall: { props: { ...chores, density: "wall" } },
});
