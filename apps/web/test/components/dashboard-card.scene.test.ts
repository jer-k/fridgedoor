import { it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { DashboardCardCases } from "./dashboard-card.cases.ts";

const region = HtmlLocator.role("region", { name: "Later today" });

it.effect("names the card from its heading and renders the supplied content and action", () =>
  Effect.gen(function* () {
    const { component, args } = fromCase(DashboardCardCases.plans);
    const scene = yield* HtmlScene.make(component, args);
    const more = HtmlLocator.role("button", { name: "More plans", expanded: false });
    const extraPlan = Locator.text("Pack tomorrow’s lunch");
    const plans = Locator.inside(region, HtmlLocator.role("list"));

    scene
      .expect(
        Locator.inside(region, HtmlLocator.role("heading", { name: "Later today", level: 2 })),
      )
      .toExist()
      .expect(Locator.inside(plans, Locator.text("Return library books")))
      .toExist()
      .expect(extraPlan)
      .toBeAbsent()
      .click(Locator.inside(region, more))
      .expect(HtmlLocator.role("button", { name: "Fewer plans", expanded: true }))
      .toExist()
      .expect(extraPlan)
      .toExist();
  }),
);

it.effect("supports a nested heading and omits the unused action slot", () =>
  Effect.gen(function* () {
    const { component, args } = fromCase(DashboardCardCases.summary);
    const scene = yield* HtmlScene.make(component, args);

    scene
      .expect(
        Locator.inside(region, HtmlLocator.role("heading", { name: "Later today", level: 3 })),
      )
      .toExist()
      .expect(Locator.inside(region, HtmlLocator.role("button")))
      .toBeAbsent()
      .expect(Locator.attr("class", "fd-dashboard-card-action"))
      .toBeAbsent();
  }),
);
