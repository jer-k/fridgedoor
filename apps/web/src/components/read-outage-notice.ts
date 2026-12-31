import {
  combineReadOutages,
  outageForReads,
  readOutageText,
  type ReadOutage,
} from "#domain/api/read-outage";
import { Schema } from "effect";
import type { AsyncResult } from "effect/reactivity";
import { Html } from "effect/ui/html";
import { KeepPanelFocus } from "./keep-panel-focus.ts";
import { Button } from "./ui/button.ts";
import { Row } from "./ui/row.ts";
import { Text } from "./ui/text.ts";

export const ReadOutageReport = Schema.NullOr(
  Schema.Struct({
    timestamp: Schema.Finite,
    unreachable: Schema.Boolean,
    writesBlocked: Schema.Boolean,
  }),
);

export const ReadOutageOwner = Html.component({
  name: "ReadOutageOwner",
  model: Schema.Null,
  message: Schema.Never,
  shares: {
    schema: Schema.Null,
    value: () => null,
    collects: { schema: ReadOutageReport },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ outage: combineReadOutages(p.collected) }),
});

const ReadOutageReporter = Html.component({
  name: "ReadOutageReporter",
  props: Schema.Struct({ outage: ReadOutageReport }),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    shell: { owner: ReadOutageOwner, optional: true, report: (_, { outage }) => outage },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.span.attr("hidden", ""),
});

export function reportReadOutage<M>(
  h: Html.H<M>,
  results: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>>,
  writesBlocked = false,
) {
  return ReadOutageReporter(h, { props: { outage: outageForReads(results, writesBlocked) } });
}

export function ReadOutageNotice<M>(
  h: Html.H<M>,
  outage: ReadOutage | null,
  now: number | null,
  timeZone: string | undefined,
  retry: M,
  focusFallback?: string,
) {
  const shown = outage !== null && now !== null;

  const frame = h.div
    .key("read-outage")
    .class(
      "read-outage",
      shown ? "rounded-control border border-solid border-line bg-tint py-1" : "sr-only m-0",
    )
    .style(
      shown
        ? { marginBlockEnd: "var(--fd-orchard-gap)", paddingInline: "var(--fd-orchard-gap)" }
        : {},
    );

  const panel =
    focusFallback === undefined
      ? frame
      : frame.onMount(
          KeepPanelFocus({ controls: shown ? ["retry"] : [], fallbackId: focusFallback }),
        );

  return panel.attr("data-visible", shown ? "" : undefined).children(
    Row(h, {
      grow: "first",
      gap: "small",
      justify: "end",
      children: [
        Text(h, {
          element: h.p.attr("role", "status"),
          children: shown
            ? [
                readOutageText(outage, now, timeZone).replace(/\s+(?=(?:AM|PM)\b)/gu, "\u00a0"),
                outage.writesBlocked && " Some actions need a fresh update.",
              ]
            : [],
        }),
        shown &&
          Button(h, {
            label: "Try again",
            accessibleLabel: "Try again to refresh this page",
            variant: "quiet",
            onPress: retry,
          }),
      ],
    }),
  );
}
