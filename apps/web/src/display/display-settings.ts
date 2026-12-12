import { Effect, Schema, Stream } from "effect";
import { Command, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Switch } from "effect/ui/kit";
import { readWallIdleReturn, saveWallIdleReturn, wallIdleMinutes } from "./wall-idle-preference.ts";
import "./display-settings.css";

const Message = UiSchema.TaggedEnum({
  LoadedPreference: { enabled: Schema.NullOr(Schema.Boolean) },
  ToggledPreference: { enabled: Schema.Boolean },
  SavedPreference: { enabled: Schema.Boolean, saved: Schema.Boolean },
});

const SavePreference = Command.make(
  "display/SaveWallIdleReturn",
  { args: { enabled: Schema.Boolean } },
  ({ enabled }) =>
    Effect.sync(() => Message.SavedPreference({ enabled, saved: saveWallIdleReturn(enabled) })),
);

export const DisplaySettingsNoDeps = Html.component({
  name: "DisplaySettings",
  model: Schema.Struct({
    enabled: Schema.NullOr(Schema.Boolean),
    error: Schema.Boolean,
  }),
  message: Message,
  restore: false,
}).make({
  init: () => ({ enabled: null, error: false }),
  subscriptions: () => [
    Subscription.make(
      "LoadWallIdleReturn",
      Stream.fromEffect(
        Effect.sync(() => Message.LoadedPreference({ enabled: readWallIdleReturn() })),
      ),
    ),
  ],
  update: {
    LoadedPreference: (_, { enabled }) => ({ enabled, error: enabled === null }),
    ToggledPreference: ($, { enabled }) => $.run(SavePreference.make({ enabled })),
    SavedPreference: ($, { enabled, saved }) =>
      saved ? $.evolve({ enabled, error: false }) : $.evolve({ error: true }),
  },
  view: (h, { enabled, error }) => {
    const heading = h.id("heading");
    const description = h.id("description");

    return h.section
      .class("settings-panel display-settings")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.attr("id", heading).children("Display"),
        Switch(h, {
          props: {
            checked: enabled === true,
            disabled: enabled === null || h.isRunning(SavePreference),
          },
          onToggle: ({ checked }) => Message.ToggledPreference({ enabled: checked }),
          view: (parts) =>
            parts
              .root(h.button.class("display-settings-switch"))
              .attr("aria-describedby", description)
              .children("Return to Today when idle", parts.thumb(h.span)),
        }),
        h.p
          .attr("id", description)
          .children(
            `On this device, wall mode returns from Calendar or Tasks to the household’s Today screen after ${wallIdleMinutes} minutes of inactivity.`,
          ),
        error &&
          h.p
            .attr("role", "alert")
            .children(
              enabled === null
                ? "Display preferences are unavailable in this browser."
                : "This browser couldn’t save the display preference.",
            ),
      );
  },
});

export const DisplaySettings = DisplaySettingsNoDeps;
