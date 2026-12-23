import { ReadOutageNotice, ReadOutageReport } from "#components/read-outage-notice";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const Message = UiSchema.TaggedEnum({ ClickedRetry: {} });

const now = Date.parse("2026-12-22T01:45:00Z");

export const ReadOutageExample = Html.component({
  name: "ReadOutageExample",
  props: Schema.Struct({
    density: Schema.Literals(["standard", "wall"]),
    report: ReadOutageReport,
  }),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: { ClickedRetry: () => true },
  view: (h, refreshed) =>
    h.section
      .attr("data-density", h.props.density)
      .children(
        ReadOutageNotice(
          h,
          refreshed ? null : h.props.report,
          now,
          "America/Los_Angeles",
          Message.ClickedRetry(),
        ),
        h.h2("Tonight"),
        h.p("Vegetable soup"),
      ),
});

export const ReadOutageCases = Case.make(ReadOutageExample, {
  "connection-lost": {
    props: {
      density: "standard",
      report: { timestamp: now - 180_000, unreachable: true, writesBlocked: false },
    },
  },
  "yesterday-on-wall": {
    props: {
      density: "wall",
      report: { timestamp: now - 86_580_000, unreachable: false, writesBlocked: true },
    },
  },
});
