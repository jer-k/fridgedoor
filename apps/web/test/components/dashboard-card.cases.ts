import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { DashboardCard } from "../../src/components/dashboard-card.ts";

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
        DashboardCard(h, {
          title: h.props.title,
          headingId: "dashboard-example-heading",
          headingLevel: h.props.headingLevel,
          headerAction: h.props.showAction
            ? h.button
                .attrs({
                  type: "button",
                  "aria-expanded": expanded ? "true" : "false",
                  "aria-controls": "dashboard-example-plans",
                })
                .on("click", Message.ClickedMorePlans())
                .children(expanded ? "Fewer plans" : "More plans")
            : undefined,
          content: h.ul
            .id("dashboard-example-plans")
            .style({ marginBlock: "0", paddingInlineStart: "1.25em" })
            .children(
              h.li("Return library books"),
              h.li("Set the table"),
              expanded && h.li("Pack tomorrow’s lunch"),
            ),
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
