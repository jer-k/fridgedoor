import { ReadOutageNotice, ReadOutageReport } from "#components/read-outage-notice";
import { Heading } from "#components/ui/heading";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const Message = UiSchema.TaggedEnum({ ClickedRetry: {} });

const now = Date.parse("2026-12-22T01:45:00Z");

export const readOutageExampleProps = Schema.Struct({
  density: Schema.optionalKey(Schema.Literals(["standard", "wall"])),
  report: ReadOutageReport,
  retryFailsOnce: Schema.optionalKey(Schema.Boolean),
});

export const ReadOutageExample = Html.component({
  name: "ReadOutageExample",
  props: readOutageExampleProps,
  model: Schema.Literals(["cached", "retry-failed", "refreshed"]),
  message: Message,
}).make({
  init: () => "cached",
  update: {
    ClickedRetry: ({ model, props }) =>
      model === "cached" && props.retryFailsOnce ? "retry-failed" : "refreshed",
  },
  view: (h, state) => {
    const fallback = h.id("tonight");
    const { report } = h.props;

    const outage =
      state === "retry-failed" && report !== null ? { ...report, unreachable: false } : report;

    return h.section.attr("data-density", h.props.density).children(
      ReadOutageNotice(
        h,
        state === "refreshed" ? null : outage,
        now,
        "America/Los_Angeles",
        Message.ClickedRetry(),
        fallback,
      ),
      Stack(h, {
        gap: "small",
        children: [
          Heading(h, { level: 3, size: "heading", id: fallback, children: ["Tonight"] }),
          Text(h, { children: ["Vegetable soup"] }),
        ],
      }),
    );
  },
});

export const ReadOutageCases = Case.make(ReadOutageExample, {
  "connection-lost": {
    props: {
      report: { timestamp: now - 180_000, unreachable: true, writesBlocked: false },
    },
  },
  "yesterday-on-wall": {
    props: {
      density: "wall",
      report: { timestamp: now - 86_580_000, unreachable: false, writesBlocked: true },
    },
  },
  "retry-and-recovery": {
    props: {
      report: { timestamp: now - 180_000, unreachable: true, writesBlocked: true },
      retryFailsOnce: true,
    },
  },
  "up-to-date": { props: { report: null } },
});
