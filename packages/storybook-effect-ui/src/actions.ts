import { Predicate } from "effect";
import type { Component, MessageLog } from "effect/ui";

/** An event a component emitted, as the message log records it. */
export type EmittedEvent = MessageLog.Update["events"][number];

/** An event a story reports, with the name its action is logged under. */
export interface StoryEvent {
  readonly name: string;
  readonly event: EmittedEvent;
}

/** The action name of an event: its tag, or `Emitted` for an untagged event. */
export const eventName = (event: EmittedEvent): string =>
  Predicate.hasProperty(event, "_tag") && Predicate.isString(event._tag) ? event._tag : "Emitted";

const isInstanceEntry = (
  entry: MessageLog.Entry,
): entry is MessageLog.Update | MessageLog.Mounted =>
  Predicate.isTagged(entry, "Update") || Predicate.isTagged(entry, "Mounted");

/**
 * Picks the events a story reports from message log entries: by default
 * those of the first mounted instance of `target`, the instance the story
 * renders, and with `all` those of every instance.
 */
export function storyEvents(
  target: Component.Definition.Any,
  all: boolean,
): (entry: MessageLog.Entry) => ReadonlyArray<StoryEvent> {
  let targetPath: string | undefined;

  return (entry) => {
    if (!isInstanceEntry(entry)) return [];

    if (!all) {
      if (entry.component.definition !== target) return [];

      targetPath ??= entry.path;

      if (entry.path !== targetPath) return [];
    }

    return entry.events.map((event) => ({ name: eventName(event), event }));
  };
}
