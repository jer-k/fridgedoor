import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Card } from "./ui/card.ts";
import { LinkButton } from "./ui/link-button.ts";
import "./first-run.css";

export const FirstRunNoDeps = Html.component({
  name: "FirstRun",
  props: Schema.Struct({ settingsHref: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const heading = h.h2.children("Set up your household");

    const note = h.p.children(
      "Add the people who share your home so everyone can see what’s theirs to do.",
    );

    const link = LinkButton(h, {
      label: "Add household members",
      variant: "primary",
      href: h.props.settingsHref,
    });

    const card = Card(h, {
      children: [heading, note, h.div.class("first-run-actions").children(link)],
    });

    return h.div.class("first-run").children(card);
  },
});

export const FirstRun = FirstRunNoDeps;
