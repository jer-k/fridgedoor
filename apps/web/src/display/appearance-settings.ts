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
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Chips } from "#components/ui/chips";
import { Field } from "#components/ui/field";
import { HiddenText } from "#components/ui/hidden-text";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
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

const schemeOptions = DisplayColorScheme.literals.map((value) => ({
  value,
  label: schemeNames[value],
}));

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

    const saveProblem = conflict
      ? `Appearance changed elsewhere. Saved choices are ${schemeNames[saved.colorScheme]} and ${paletteNames[saved.palette]}.`
      : pending !== null && issue === "unconfirmed"
        ? "Couldn’t confirm the save. Your choices are still here."
        : undefined;

    const loadProblem = h.props.unavailable
      ? "Display storage is unavailable. Allow site storage in this browser and reload Settings."
      : AsyncResult.isFailure(result)
        ? "Couldn’t load the saved appearance."
        : undefined;

    const schemeField = Field(h, {
      key: "scheme",
      label: "Color scheme",
      kind: "group",
      disabled: !editable,
      control: (field) =>
        Chips(h, {
          field,
          value: choices.colorScheme,
          options: schemeOptions,
          onSelect: (colorScheme) => AppearanceMessage.SelectedScheme({ colorScheme }),
        }),
    });

    const useSavedButton =
      conflict &&
      Button(h, {
        key: "use-saved",
        label: "Use saved",
        accessibleLabel: "Use saved appearance",
        disabled: !current,
        onPress: AppearanceMessage.ClickedUseSaved(),
      });

    const keepButton =
      conflict &&
      Button(h, {
        key: "keep",
        label: "Keep",
        accessibleLabel: "Keep my choices",
        disabled: !current,
        onPress: AppearanceMessage.ClickedKeepChoices({ version: saved.version }),
      });

    const saveAlert = Alert(h, { tone: "danger", live: true, message: saveProblem });

    const saveButton = Button(h, {
      key: "save",
      label: "Save",
      accessibleLabel: "Save appearance",
      type: "submit",
      ref: SaveButton,
      pending: busy,
      disabled: !current || pending === null || conflict,
    });

    const discardButton = Button(h, {
      key: "discard",
      label: "Discard",
      accessibleLabel: "Discard changes",
      disabled: pending === null || busy || conflict,
      onPress: AppearanceMessage.ClickedUseSaved(),
    });

    const retryButton = Button(h, {
      key: "retry",
      label: "Try again",
      accessibleLabel: "Try again to load appearance",
      pending: readWaiting(result),
      onPress: AppearanceMessage.ClickedRetry(),
    });

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: loadProblem,
      action: h.props.unavailable ? undefined : retryButton,
    });

    const paletteField = Field(h, {
      key: "palette",
      kind: "group",
      label: "Palette",
      disabled: !editable,
      control: (field) =>
        field.group(h.div.attr("role", "radiogroup").class("appearance-palettes")).children(
          DisplayPalette.literals.map((palette) =>
            h.label
              .key(palette)
              .class("appearance-choice")
              .children(
                field
                  .part(h.input)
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
    });

    const form = Stack(h, {
      element: h.form.on("submit", AppearanceMessage.SubmittedAppearance(), {
        preventDefault: true,
      }),
      gap: "large",
      children: [
        h.div
          .on("keyup", ({ key }) =>
            key === "Enter" ? AppearanceMessage.SubmittedAppearance() : undefined,
          )
          .children(schemeField),
        paletteField,
        saveAlert,
        conflict &&
          Row(h, {
            element: h.div.key("conflict"),
            gap: "small",
            justify: "end",
            children: [useSavedButton, keepButton],
          }),
        Row(h, {
          element: h.div.key("actions"),
          gap: "small",
          justify: "end",
          children: [!conflict && discardButton, saveButton],
        }),
      ],
    });

    return Card(h, {
      title: "Appearance",
      headingLevel: 3,
      children: [
        Text(h, {
          tone: "muted",
          children: [
            "Choose how fridgedoor looks on this display. System follows this device’s light or dark setting.",
          ],
        }),
        form,
        busy &&
          Text(h, {
            element: h.p.attr("role", "status"),
            tone: "muted",
            children: ["Saving appearance…"],
          }),
        HiddenText(h, {
          element: h.p.attr("role", "status"),
          children: [
            AsyncResult.isInitial(result) && !h.props.unavailable && "Loading appearance…",
          ],
        }),
        loadAlert,
      ],
    });
  },
});

export const AppearanceSettings = AppearanceSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetDisplayAppearance.layer, SaveAppearance.layer).pipe(
      Layer.provide(DisplayAppearanceClient.layer),
    ),
  ),
);
