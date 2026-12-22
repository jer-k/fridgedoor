import { Schema } from "effect";
import { Html } from "effect/ui/html";

export const SetupStep = Schema.Literals(["name", "zone", "members", "calendars"]);

/** Only the guide collects open editors. Draft contents stay in the form that owns them. */
export const SetupProgress = Html.component({
  name: "SetupProgress",
  model: Schema.Null,
  message: Schema.Never,
  shares: {
    schema: Schema.Null,
    value: () => null,
    collects: { schema: Schema.NullOr(SetupStep) },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ openEditors: p.collected.filter((step) => step !== null) }),
});
