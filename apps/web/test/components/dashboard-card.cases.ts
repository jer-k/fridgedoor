import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Card } from "../../src/components/ui/card.ts";
import { IconButton } from "../../src/components/ui/icon-button.ts";
import { chevronDown } from "../../src/components/ui/icons/chevron-down.ts";
import { chevronUp } from "../../src/components/ui/icons/chevron-up.ts";

const Message = UiSchema.TaggedEnum({ ClickedMorePlans: {} });

const DashboardCardExample = Html.component({
  name: "DashboardCardExample",
  props: Schema.Struct({
    title: Schema.String,
    showAction: Schema.Boolean,
    density: Schema.optional(Schema.Literal("wall")),
    headingLevel: Schema.optional(Schema.Literals([2, 3, 4, 5, 6])),
  }),
  model: Schema.Struct({ expanded: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ expanded: false }),
  update: { ClickedMorePlans: ($) => $.evolve({ expanded: !$.model.expanded }) },
  view: (h, { expanded }) =>
    h.div
      .attr("data-density", h.props.density)
      .style({ maxInlineSize: "36rem" })
      .children(
        Card(h, {
          title: h.props.title,
          headingLevel: h.props.headingLevel,
          action: h.props.showAction
            ? IconButton(h, {
                label: expanded ? "Fewer plans" : "More plans",
                icon: expanded ? chevronUp : chevronDown,
                expanded,
                controls: "dashboard-example-plans",
                onPress: Message.ClickedMorePlans(),
              })
            : undefined,
          children: [
            h.ul
              .id("dashboard-example-plans")
              .style({ marginBlock: "0", paddingInlineStart: "1.25em" })
              .children(
                h.li("Return library books"),
                h.li("Set the table"),
                expanded && h.li("Pack tomorrow’s lunch"),
              ),
          ],
        }),
      ),
});

const plans = { title: "Later today", showAction: true };

/** Sample plans for the dashboard card's workbench, story, and scene tests. */
export const DashboardCardCases = Case.make(DashboardCardExample, {
  plans: { props: plans },
  summary: { props: { ...plans, showAction: false, headingLevel: 3 } },
  wall: { props: { ...plans, density: "wall" } },
  "long-title": { props: { ...plans, title: "Plans for the neighborhood library fundraiser" } },
});
