import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { IdleDetector, IdleDetectorEvents, IdleDetectorProps } from "../src/idle-detector.ts";

const WakeReason = IdleDetectorEvents.cases.Woke.fields.reason;

const ExampleProps = Schema.Struct({
  idleAfterMs: IdleDetectorProps.fields.idleAfterMs,
  enabled: IdleDetectorProps.fields.enabled,
  secondZone: Schema.optional(Schema.Boolean),
});

const ExampleMessage = UiSchema.TaggedEnum({
  EnteredIdle: {},
  Woke: { reason: WakeReason },
  ClickedReset: {},
  ClickedNote: {},
});

const controlSize = { minHeight: "44px" };

const IdleDetectorExample = Html.component({
  name: "IdleDetectorExample",
  props: ExampleProps,
  model: Schema.Struct({
    idleEvents: Schema.Natural,
    wakeEvents: Schema.Natural,
    lastWakeReason: Schema.NullOr(WakeReason),
    resetCount: Schema.Natural,
    noteClicks: Schema.Natural,
  }),
  message: ExampleMessage,
}).make({
  init: () => ({
    idleEvents: 0,
    wakeEvents: 0,
    lastWakeReason: null,
    resetCount: 0,
    noteClicks: 0,
  }),
  update: {
    EnteredIdle: ($) => $.evolve({ idleEvents: (count) => count + 1 }),
    Woke: ($, { reason }) => $.evolve({ wakeEvents: (count) => count + 1, lastWakeReason: reason }),
    ClickedReset: ($) => $.evolve({ resetCount: (count) => count + 1 }),
    ClickedNote: ($) => $.evolve({ noteClicks: (count) => count + 1 }),
  },
  view: (h, model) =>
    IdleDetector(h, {
      props: {
        idleAfterMs: h.props.idleAfterMs,
        enabled: h.props.enabled,
        resetKey: model.resetCount,
      },
      onEmit: {
        BecameIdle: () => ExampleMessage.EnteredIdle(),
        Woke: ({ reason }) => ExampleMessage.Woke({ reason }),
      },
      view: (idleDetector) =>
        h.div
          .style({ display: "grid", gap: "12px", justifyItems: "start" })
          .children(
            h.p
              .attr("role", "status")
              .children(
                idleDetector.enabled ? (idleDetector.idle ? "Idle" : "Active") : "Disabled",
              ),
            h.p(`Idle events: ${model.idleEvents}`),
            h.p(`Wake events: ${model.wakeEvents}`),
            idleDetector
              .zone(h.fieldset.attr("aria-label", "Schedule notes"))
              .children(
                h.label.children(
                  "Schedule note ",
                  h.input.attr("name", "schedule-note").style(controlSize),
                ),
              ),
            h.props.secondZone === false
              ? undefined
              : idleDetector
                  .zone(h.section.attr("aria-label", "Chore notes"))
                  .children(
                    h.button
                      .attr("type", "button")
                      .on("click", ExampleMessage.ClickedNote())
                      .style(controlSize)
                      .children("Open chore note"),
                    h.p(`Chore notes opened: ${model.noteClicks}`),
                  ),
            h.label.children(
              "Outside note ",
              h.input.attr("name", "outside-note").style(controlSize),
            ),
            h.button
              .attrs({ type: "button", name: "reset-idle" })
              .on("click", ExampleMessage.ClickedReset())
              .style(controlSize)
              .children("Reset idle timer"),
          ),
    }),
});

/** Workbench fixtures shared by the tests and Storybook. */
export const IdleDetectorCases = Case.make(IdleDetectorExample, {
  zones: { props: { idleAfterMs: 1500, enabled: true, secondZone: true } },
  disabled: { props: { idleAfterMs: 1500, enabled: false, secondZone: true } },
});
