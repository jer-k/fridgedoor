import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";

export const ReminderWakeMessage = UiSchema.TaggedEnum({
  WokeForReminder: { coveredSince: Schema.Finite },
});

export const ReminderWakeOwner = Component.sharedKey({
  name: "WallIdleReturn",
  schema: Schema.Null,
  message: ReminderWakeMessage,
  receives: ["WokeForReminder"],
});
