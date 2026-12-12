import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { StatusBadge } from "../../src/components/status-badge.ts";

/** Mounts the view helper on its own for the workbench and Storybook. */
export const StatusBadgeExample = Html.component({
  name: "StatusBadge",
  props: Schema.Struct({
    label: Schema.String,
    tone: Schema.optional(Schema.Literals(["neutral", "positive", "warning"])),
    marker: Schema.optional(Schema.Boolean),
    direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => h.div.attr("dir", h.props.direction).children(StatusBadge(h, h.props)),
});

/** Status labels that exercise tones, the optional marker, and wrapping. */
export const StatusBadgeCases = Case.make(StatusBadgeExample, {
  connected: { props: { label: "Calendar connected", tone: "positive", marker: true } },
  waiting: { props: { label: "Waiting to sync" } },
  warning: { props: { label: "Sync needs attention", tone: "warning", marker: true } },
  "long-rtl": {
    props: {
      label: "تعذّرت مزامنة التقويم WorkbenchCalendarWithAnUnusuallyLongUnbrokenName1234567890",
      tone: "warning",
      marker: true,
      direction: "rtl",
    },
  },
});
