import { Effect, Schema } from "effect";
import { Command, Mount, UiSchema } from "effect/ui";
import { Html, Markdown, MarkdownParser } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import source from "../../../../../../docs/design-system/foundations.md?raw";
import { Button } from "../../../../src/components/ui/button.ts";
import { Card } from "../../../../src/components/ui/card.ts";
import { Checkbox } from "../../../../src/components/ui/checkbox.ts";
import { Dialog } from "../../../../src/components/ui/dialog.ts";
import { refreshCw } from "../../../../src/components/ui/icons/refresh-cw.ts";
import { Menu } from "../../../../src/components/ui/menu.ts";
import { SegmentedControl } from "../../../../src/components/ui/segmented-control.ts";
import { specimen } from "../library.cases.ts";
import { colorGroups } from "./colors.ts";
import { Measure } from "./measure.ts";
import { spec } from "./spec.ts";
import "./foundations.css";

const { intro, details } = spec(source, "Choosing a component");

const [body = "", references = ""] = details.split("\n---\n");

export const foundationPage = { intro, details: references };

const names = [
  "Choosing a component",
  "Spacing",
  "Layout",
  "Borders",
  "Touch targets",
  "Typography",
  "Colors",
  "Corners",
  "Elevation",
  "Motion",
  "Interaction states",
  "Accessibility",
  "Icons",
] as const;

const sections = body.split("\n## ").slice(1);

const topics = names.map((name, index) => {
  const [heading, ...paragraphs] = sections[index]?.split("\n") ?? [];

  if (heading !== name) throw new Error(`Expected a Foundations section for ${name}`);

  return {
    name,
    id: name.toLowerCase().replaceAll(" ", "-"),
    description: MarkdownParser.parseMarkdown(paragraphs.join("\n")),
  };
});

const Values = Schema.Record(Schema.String, Schema.String);

const Message = UiSchema.TaggedEnum({
  Measured: { values: Values },
  ToggledMeasurements: {},
  ChoseCompact: { compact: Schema.Boolean },
  ChangedMeal: {},
  ToggledBox: {},
  ClickedCopy: { token: Schema.String },
  FinishedCopy: { token: Schema.String, success: Schema.Boolean },
  OpenedMenu: {},
  OpenedDialog: {},
  ClosedOverlay: {},
  PressedExample: {},
});

type Message = typeof Message.Type;

const Model = Schema.Struct({
  values: Values,
  show: Schema.Boolean,
  compact: Schema.Boolean,
  alternate: Schema.Boolean,
  checked: Schema.Boolean,
  token: Schema.String,
  copied: Schema.Boolean,
  overlay: Schema.String,
  presses: Schema.Int,
});

type Model = typeof Model.Type;

const CopyToken = Command.make(
  "Foundations/CopyToken",
  { args: { token: Schema.String } },
  ({ token }) =>
    Effect.tryPromise(() => navigator.clipboard.writeText(token)).pipe(
      Effect.match({
        onSuccess: () => Message.FinishedCopy({ token, success: true }),
        onFailure: () => Message.FinishedCopy({ token, success: false }),
      }),
    ),
);

const palette = (h: Html.H<Message>, state: Model) =>
  colorGroups.map(({ title, rows }) =>
    h.div
      .key(title)
      .class("fd-palette")
      .children(
        h.h3(title),
        rows.map(([name, pair, use]) => {
          const token = `--fd-orchard-${name}`;
          const edge = title === "Boundaries" || name === "scrim";

          const foreground =
            title === "Content" ||
            name === "warning" ||
            name === "danger" ||
            title === "Boundaries";

          const variable = `var(${token})`;
          const companion = `var(--fd-orchard-${pair})`;

          return h.div
            .key(name)
            .class("fd-color-row")
            .children(
              h.span.class("fd-color-base").children(
                h.span
                  .class("fd-color-sample")
                  .attr("aria-hidden", "true")
                  .attr("data-swatch", name)
                  .attr("data-foreground", foreground ? "" : undefined)
                  .style({
                    backgroundColor: foreground ? companion : variable,
                    color: foreground ? variable : companion,
                  })
                  .children(edge ? h.span.class("fd-color-edge") : "Aa"),
              ),
              h.div
                .class("fd-color-info")
                .children(
                  h.strong(use),
                  h.code(token),
                  h.span
                    .class("fd-library__note")
                    .children(
                      `${state.values["hex-" + name] ?? ""} · ${state.values["ratio-" + name] ?? ""} with ${pair}`,
                    ),
                  h.span
                    .attr("role", "status")
                    .children(
                      state.token === token
                        ? state.copied
                          ? "Copied"
                          : "Select the token and copy it manually."
                        : "",
                    ),
                ),
              Button(h, {
                label: "Copy",
                variant: "quiet",
                accessibleLabel: `Copy ${name}`,
                onPress: Message.ClickedCopy({ token }),
              }),
            );
        }),
      ),
  );

const layout = (h: Html.H<Message>, { show, compact, alternate, values: v }: Model) =>
  h.div.class("fd-layout").children(
    SegmentedControl(h, {
      key: "card-spacing",
      label: "Example density",
      value: compact ? "compact" : "standard",
      options: [
        { value: "standard", label: "Default" },
        { value: "compact", label: "Compact" },
      ],
      onSelect: (value) => Message.ChoseCompact({ compact: value === "compact" }),
    }),
    h.div
      .class("fd-measure")
      .attr("data-show", show ? "" : undefined)
      .children(
        Card(h, {
          title: "Dinner",
          density: compact ? "compact" : "standard",
          headingLevel: 3,
          action: Button(h, {
            iconOnly: true,
            label: "Change dinner",
            size: compact ? "compact" : "standard",
            icon: refreshCw,
            variant: "secondary",
            onPress: Message.ChangedMeal(),
          }),
          children: [
            h.span.attr("aria-live", "polite").children(alternate ? "Bean tacos" : "Tomato soup"),
          ],
        }),
        show &&
          v.target !== undefined &&
          h.div
            .class("fd-overlay")
            .attr("aria-hidden", "true")
            .children(
              h.span.class("fd-padding").style({
                borderWidth: v.padding,
                inset: `0 calc(${v.gutter} + ${v.edge})`,
                top: v.padTop,
                bottom: v.padTop,
                borderRadius: v.radius,
              }),
              h.span.class("fd-gap").style({
                top: v.gapTop,
                height: v.gap,
                insetInline: `calc(${v.gutter} + ${v.padding} + ${v.edge})`,
              }),
              h.span
                .class("fd-hit")
                .style({ top: v.top, left: v.left, width: v.targetWidth, height: v.target }),
            ),
      ),
    h.div.children(
      Button(h, {
        label: show ? "Hide measurements" : "Show measurements",
        expanded: show,
        onPress: Message.ToggledMeasurements(),
      }),
    ),
    show &&
      h.div.class("fd-readings").children(
        (
          [
            ["Gutter", v.gutter],
            ["Padding", v.padding],
            ["Gap", v.gap],
            ["Border", v.edge],
            ["Radius", v.radius],
            ["Button face", v.face],
            ["Icon", v.glyph],
            [
              "Hit area",
              v.target &&
                (v.target === v.targetWidth
                  ? `${v.target} square`
                  : `${v.targetWidth} × ${v.target}`),
            ],
          ] as const
        ).map(([name, value]) => h.div.key(name).children(h.strong(name), h.span(value))),
      ),
  );

const motion = (h: Html.H<Message>, state: Model) =>
  h.div.class("fd-layout").children(
    h.div.class("fd-readings").children(
      ["press", "menu", "menu-exit", "dialog", "dialog-exit"].map((name) =>
        h.div
          .key(name)
          .attr("data-duration", name)
          .children(h.code(`duration-${name}`), h.strong(state.values["duration-" + name])),
      ),
    ),
    h.div.class("fd-try").children(
      Menu(h, {
        id: "motion-menu",
        open: state.overlay === "menu",
        onOpen: Message.OpenedMenu(),
        onClose: Message.ClosedOverlay(),
        trigger: (part) => Button(h, { label: "Open menu", part }),
        items: [{ key: "close", label: "Close menu", onPress: Message.ClosedOverlay() }],
      }),
      Dialog(h, {
        id: "motion-dialog",
        title: "Dialog motion",
        open: state.overlay === "dialog",
        onOpen: Message.OpenedDialog(),
        onClose: Message.ClosedOverlay(),
        trigger: (part) => Button(h, { label: "Open dialog", part }),
        children: [h.span("Close this dialog to compare the exit with the entrance.")],
        actions: (close) => [Button(h, { label: "Close", part: close })],
      }),
    ),
  );

const example = (h: Html.H<Message>, name: (typeof names)[number], state: Model) => {
  switch (name) {
    case "Choosing a component":
      return undefined;
    case "Layout":
      return layout(h, state);
    case "Colors":
      return palette(h, state);
    case "Touch targets":
      return h.div.class("fd-try").children(
        h.div.class("fd-check-area").children(
          Checkbox(h, {
            label: "Try the full tap area",
            checked: state.checked,
            onToggle: () => Message.ToggledBox(),
          }),
        ),
        h.span(`${state.values.checkTarget ?? ""} square · Try the space around the checkbox`),
      );
    case "Elevation":
      return h.div
        .class("fd-elevation")
        .children(
          ["panel", "popup"].map((name) =>
            h.div
              .key(name)
              .children(
                h.div.attr("data-shadow", name).children(`shadow-${name}`),
                h.code(state.values["shadow-" + name]),
              ),
          ),
        );
    case "Motion":
      return motion(h, state);
    case "Interaction states":
      return h.div
        .class("fd-try")
        .children(
          Button(h, { label: "Press me", variant: "primary", onPress: Message.PressedExample() }),
          Button(h, { label: "Disabled", disabled: true }),
          Button(h, { label: "Saving", pending: true }),
          h.span.attr("role", "status").children(`Presses · ${state.presses}`),
        );
    case "Accessibility":
      return h.div
        .class("fd-readings")
        .children(
          h.div.children(h.strong("Ink on surface"), h.span(state.values["ratio-ink"])),
          h.div.children(h.strong("Focus on surface"), h.span(state.values["ratio-focus"])),
        );
    default:
      return specimen(h, name, state.values);
  }
};

const FoundationOverview = Html.component({
  name: "FoundationOverview",
  model: Model,
  message: Message,
}).make({
  init: () => ({
    values: {},
    show: false,
    compact: false,
    alternate: false,
    checked: false,
    token: "",
    copied: false,
    overlay: "",
    presses: 0,
  }),
  update: {
    Measured: ($, { values }) => $.evolve({ values }),
    ToggledMeasurements: ($) => $.evolve({ show: !$.model.show }),
    ChoseCompact: ($, { compact }) => $.evolve({ compact }),
    ChangedMeal: ($) => $.evolve({ alternate: !$.model.alternate }),
    ToggledBox: ($) => $.evolve({ checked: !$.model.checked }),
    ClickedCopy: ($, { token }) => $.run(CopyToken.make({ token })),
    FinishedCopy: ($, { token, success }) => $.evolve({ token, copied: success }),
    OpenedMenu: ($) => $.evolve({ overlay: "menu" }),
    OpenedDialog: ($) => $.evolve({ overlay: "dialog" }),
    ClosedOverlay: ($) => $.evolve({ overlay: "" }),
    PressedExample: ($) => $.evolve({ presses: $.model.presses + 1 }),
  },
  view: (h, state) =>
    h.div
      .class("fd-library fd-foundations")
      .onMount(Measure().pipe(Mount.map((values) => Message.Measured({ values }))))
      .children(
        h.nav
          .class("fd-library__links")
          .attr("aria-label", "On this page")
          .children(
            topics.map(({ name, id }) =>
              h.a.key(id).attr("href", `#${id}`).attr("target", "_self").children(name),
            ),
          ),
        topics.map(({ name, id, description }) =>
          h.section
            .key(id)
            .class("fd-library__section")
            .id(id)
            .children(
              h.h2(name),
              Markdown.viewBlocks(h, description, {
                views: {
                  Link: (h, link, content) =>
                    h.a.attr("href", link.url).attr("target", "_top").children(content),
                },
              }),
              example(h, name, state),
            ),
        ),
      ),
});

export const FoundationCases = Case.make(FoundationOverview, { overview: {} });
