import { readWaiting } from "#queries/retry-failed-read";
import { GetDisplayAppearance } from "#queries/get-display-appearance";
import {
  DisplayAppearance,
  DisplayColorScheme,
  DisplayId,
  DisplayPalette,
  DisplayAppearanceWrite,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Renderer, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { DisplayAppearanceClient } from "./display-appearance.ts";
import "./appearance-settings.css";

const SaveButton = Renderer.ref<HTMLButtonElement>("SaveAppearanceButton");

const focusSave = HtmlCommand.focus(SaveButton, () => Component.noop);

const Issue = Schema.Literals(["conflict", "unconfirmed"]);

export const AppearanceMessage = UiSchema.TaggedEnum({
  SelectedScheme: { colorScheme: DisplayColorScheme },
  SelectedPalette: { palette: DisplayPalette },
  SubmittedAppearance: {},
  ClickedUseSaved: {},
  ClickedKeepChoices: { version: DisplayAppearance.fields.version },
  ReceivedAppearance: {},
  ClickedRetry: {},
  FinishedSave: { appearance: Schema.NullOr(DisplayAppearance), issue: Schema.NullOr(Issue) },
});

export class SaveAppearance extends Command.Service<SaveAppearance>()("display/SaveAppearance", {
  args: { id: DisplayId, payload: DisplayAppearanceWrite },
  success: AppearanceMessage.cases.FinishedSave,
  mode: "switch",
  invalidates: ({ id }) => [GetDisplayAppearance.entry({ id })],
  writes: ({ appearance }) =>
    appearance === null ? [] : [GetDisplayAppearance.set({ id: appearance.id }, appearance)],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayAppearanceClient,
      (client) =>
        ({ id, payload }) =>
          client.save(id, payload).pipe(
            Effect.match({
              onSuccess: (appearance) =>
                AppearanceMessage.FinishedSave({ appearance, issue: null }),
              onFailure: (error) =>
                AppearanceMessage.FinishedSave({
                  appearance: null,
                  issue: Predicate.isTagged("Conflict")(error) ? "conflict" : "unconfirmed",
                }),
            }),
          ),
    ),
  );
}

const RetryAppearance = Command.make(
  "display/RetryAppearance",
  { args: { id: DisplayId } },
  ({ id }) => GetDisplayAppearance.invalidate({ id }),
);

const schemeNames = { system: "System", light: "Light", dark: "Dark" } as const;

const paletteNames = { orchard: "Orchard", cider: "Cider", plum: "Plum", slate: "Slate" } as const;

const differs = (a: typeof DisplayAppearance.Type, b: typeof DisplayAppearance.Type) =>
  a.colorScheme !== b.colorScheme || a.palette !== b.palette;

const activeDraft = (
  draft: typeof DisplayAppearance.Type | null,
  saved: typeof DisplayAppearance.Type | null,
) => (draft !== null && (saved === null || differs(draft, saved)) ? draft : null);

/**
 * Whether the card still waits on a save. The saved appearance can show the
 * submitted choices before the save answers, and the save is over once it does.
 */
const inFlight = (
  saving: boolean,
  draft: typeof DisplayAppearance.Type | null,
  saved: typeof DisplayAppearance.Type | null,
) => saving && activeDraft(draft, saved) !== null;

export const AppearanceSettingsNoDeps = Html.component({
  name: "AppearanceSettings",
  props: Schema.Struct({
    id: Schema.NullOr(DisplayId),
    unavailable: Schema.Boolean,
    fallback: Schema.Struct({ colorScheme: DisplayColorScheme, palette: DisplayPalette }),
  }),
  model: Schema.Struct({
    draft: Schema.NullOr(DisplayAppearance),
    saving: Schema.Boolean,
    issue: Schema.NullOr(Issue),
  }),
  message: AppearanceMessage,
  restore: false,
  queries: {
    appearance: {
      query: GetDisplayAppearance,
      args: ({ props }) => (props.id === null ? undefined : { id: props.id }),
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? AppearanceMessage.ReceivedAppearance()
          : undefined,
    },
  },
}).make({
  init: () => ({ draft: null, saving: false, issue: null }),
  update: {
    ReceivedAppearance: ($) => {
      const saved = AsyncResult.getOrElse($.queries.appearance, () => null);

      return $.model.draft !== null && saved !== null && !differs($.model.draft, saved)
        ? $.evolve({ draft: null, issue: null })
        : $.model;
    },
    SelectedScheme: ($, { colorScheme }) => {
      const saved = AsyncResult.getOrElse($.queries.appearance, () => null);
      const pending = activeDraft($.model.draft, saved);
      const current = pending ?? saved;

      return inFlight($.model.saving, $.model.draft, saved) || current === null
        ? $.model
        : $.evolve({
            saving: false,
            draft: activeDraft({ ...current, colorScheme }, saved),
            issue: pending === null ? null : $.model.issue,
          });
    },
    SelectedPalette: ($, { palette }) => {
      const saved = AsyncResult.getOrElse($.queries.appearance, () => null);
      const pending = activeDraft($.model.draft, saved);
      const current = pending ?? saved;

      return inFlight($.model.saving, $.model.draft, saved) || current === null
        ? $.model
        : $.evolve({
            saving: false,
            draft: activeDraft({ ...current, palette }, saved),
            issue: pending === null ? null : $.model.issue,
          });
    },
    SubmittedAppearance: ($) => {
      const { draft, saving, issue } = $.model;
      const result = $.queries.appearance;

      if (
        saving ||
        draft === null ||
        issue === "conflict" ||
        !AsyncResult.isSuccess(result) ||
        draft.version !== result.value.version ||
        !differs(draft, result.value)
      )
        return $.model;

      const { id, ...payload } = draft;

      return $.evolve({ saving: true, issue: null }).run(
        focusSave,
        SaveAppearance.make({ id, payload }),
      );
    },
    ClickedUseSaved: ($) => $.evolve({ draft: null, issue: null }).run(focusSave),
    ClickedKeepChoices: ($, { version }) => {
      const { draft, saving } = $.model;
      const result = $.queries.appearance;

      return saving ||
        draft === null ||
        !AsyncResult.isSuccess(result) ||
        result.value.version !== version
        ? $.model
        : $.evolve({ draft: { ...draft, version: result.value.version }, issue: null }).run(
            focusSave,
          );
    },
    ClickedRetry: ($) =>
      $.props.id === null
        ? $.model
        : $.run(RetryAppearance.make({ id: $.props.id }).pipe(Command.asNoop)),
    FinishedSave: ($, { issue }) =>
      $.model.saving
        ? $.evolve({
            saving: false,
            issue,
            draft: issue === null ? null : $.model.draft,
          })
        : $.model,
  },
  view: (h, { draft, saving, issue }) => {
    const heading = h.id("heading");
    const result = h.queries.appearance;
    const saved = AsyncResult.getOrElse(result, () => null);
    const pending = activeDraft(draft, saved);
    const choices = pending ?? saved ?? h.props.fallback;
    const busy = inFlight(saving, draft, saved);
    const editable = !busy && saved !== null;
    const current = AsyncResult.isSuccess(result);

    const conflict =
      !busy &&
      pending !== null &&
      saved !== null &&
      (issue === "conflict" || pending.version !== saved.version);

    const previewTheme = choices.colorScheme === "system" ? undefined : choices.colorScheme;

    return h.section
      .class("settings-panel appearance-settings")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.attr("id", heading).children("Appearance"),
        h.p(
          "Choose how fridgedoor looks on this display. System follows this device’s light or dark setting.",
        ),
        h.form
          .class("appearance-form")
          .on("submit", AppearanceMessage.SubmittedAppearance(), { preventDefault: true })
          .children(
            h.fieldset.disabled(!editable).children(
              h.legend("Color scheme"),
              h.div.class("appearance-schemes").children(
                DisplayColorScheme.literals.map((colorScheme) =>
                  h.label.class("appearance-choice").children(
                    h.input
                      .attrs({ type: "radio", name: h.id("scheme"), value: colorScheme })
                      .checked(choices.colorScheme === colorScheme)
                      .on("change", AppearanceMessage.SelectedScheme({ colorScheme })),
                    h.span(schemeNames[colorScheme]),
                  ),
                ),
              ),
            ),
            h.fieldset.disabled(!editable).children(
              h.legend("Palette"),
              h.div.class("appearance-palettes").children(
                DisplayPalette.literals.map((palette) =>
                  h.label.class("appearance-choice appearance-palette").children(
                    h.input
                      .attrs({ type: "radio", name: h.id("palette"), value: palette })
                      .checked(choices.palette === palette)
                      .on("change", AppearanceMessage.SelectedPalette({ palette })),
                    h.span
                      .class("appearance-preview")
                      .attrs({
                        "aria-hidden": "true",
                        "data-palette": palette,
                        "data-theme": previewTheme,
                      })
                      .children(
                        h.span.class("appearance-preview-heading").children("Today"),
                        h.span
                          .class("appearance-preview-card")
                          .children(
                            h.span.class("appearance-preview-lines"),
                            h.span
                              .class("appearance-preview-accent")
                              .children(choices.palette === palette ? "✓" : null),
                          ),
                      ),
                    h.span(paletteNames[palette]),
                  ),
                ),
              ),
            ),
            conflict &&
              h.div.class("appearance-message").children(
                h.p
                  .attr("role", "alert")
                  .children(
                    `Appearance changed elsewhere. Saved choices are ${schemeNames[saved.colorScheme]} and ${paletteNames[saved.palette]}.`,
                  ),
                h.div.class("appearance-actions").children(
                  h.button
                    .class("appearance-button")
                    .attr("type", "button")
                    .disabled(!current)
                    .on("click", AppearanceMessage.ClickedUseSaved())
                    .children("Use saved appearance"),
                  h.button
                    .class("appearance-button")
                    .attr("type", "button")
                    .disabled(!current)
                    .on("click", AppearanceMessage.ClickedKeepChoices({ version: saved.version }))
                    .children("Keep my choices"),
                ),
              ),
            !conflict &&
              pending !== null &&
              issue === "unconfirmed" &&
              h.p
                .class("appearance-message")
                .attr("role", "alert")
                .children("Couldn’t confirm the save. Your choices are still here."),
            h.div
              .key("actions")
              .class("appearance-actions")
              .children(
                h.button
                  .ref(SaveButton)
                  .class("appearance-button appearance-save")
                  .attr("type", "submit")
                  .attr(
                    "aria-disabled",
                    !current || busy || pending === null || conflict ? "true" : undefined,
                  )
                  .children("Save appearance"),
                !conflict &&
                  pending !== null &&
                  !busy &&
                  h.button
                    .class("appearance-button")
                    .attr("type", "button")
                    .on("click", AppearanceMessage.ClickedUseSaved())
                    .children("Discard changes"),
              ),
          ),
        busy && h.p.attr("role", "status").children("Saving appearance…"),
        h.props.unavailable
          ? h.p
              .class("appearance-message")
              .attr("role", "alert")
              .children(
                "Display storage is unavailable. Allow site storage in this browser and reload Settings.",
              )
          : AsyncResult.match(result, {
              onInitial: () => h.p("Loading appearance…"),
              onSuccess: () => null,
              onFailure: () =>
                h.div
                  .class("appearance-message")
                  .children(
                    h.p.attr("role", "alert").children("Couldn’t load the saved appearance."),
                    h.button
                      .class("appearance-button")
                      .attr("type", "button")
                      .disabled(readWaiting(result))
                      .on("click", AppearanceMessage.ClickedRetry())
                      .children("Retry loading appearance"),
                  ),
            }),
      );
  },
});

export const AppearanceSettings = AppearanceSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDisplayAppearance.layer, SaveAppearance.layer).pipe(
      Layer.provide(DisplayAppearanceClient.layer),
    ),
  ),
);
