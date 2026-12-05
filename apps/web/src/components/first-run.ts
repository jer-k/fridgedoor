import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const FirstRunNoDeps = Html.component({
  name: "FirstRun",
  props: Schema.Struct({ settingsHref: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.section
      .class("onboarding")
      .children(
        h.h2("Set up your household"),
        h.p("Add the people who share your home so everyone can see what’s theirs to do."),
        h.a
          .class("editor-button editor-primary app-link")
          .attr("href", h.props.settingsHref)
          .children("Add household members"),
      ),
});

export const FirstRun = FirstRunNoDeps;
