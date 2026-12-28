import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Card } from "./ui/card.ts";
import { plus } from "./ui/icons/plus.ts";
import { LinkButton } from "./ui/link-button.ts";
import { Row } from "./ui/row.ts";
import { Text } from "./ui/text.ts";

export const FirstRunNoDeps = Html.component({
  name: "FirstRun",
  props: Schema.Struct({
    settingsHref: Schema.String,
    alongsideTasks: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const link = LinkButton(h, {
      label: "Add",
      accessibleLabel: "Add household members",
      icon: plus,
      variant: h.props.alongsideTasks ? "secondary" : "primary",
      href: h.props.settingsHref,
    });

    return Card(h, {
      title: "Who lives here?",
      children: [
        Text(h, {
          tone: "muted",
          children: ["Add the people in your home so everyone can see their tasks."],
        }),
        Row(h, { children: [link] }),
      ],
    });
  },
});

export const FirstRun = FirstRunNoDeps;
