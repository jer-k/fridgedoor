import { Schema } from "effect";
import { UiSchema } from "effect/ui";

const State = Schema.Literals(["clean", "changed", "saving", "unconfirmed"]);

/** Editors own their drafts and write receipts. Only their closing state leaves the editor. */
const ChangedDeparture = { editor: Schema.Literals(["travel", "preparation"]), state: State };

export const DepartureEvents = UiSchema.TaggedEnum({ ChangedDeparture });

export type DepartureChange = typeof DepartureEvents.Type;

export const DepartureDrafts = Schema.Struct({
  travel: State,
  preparation: State,
  asking: Schema.Boolean,
});

type Drafts = typeof DepartureDrafts.Type;

export const cleanDeparture: Drafts = { travel: "clean", preparation: "clean", asking: false };

export const departureMessages = {
  ChangedDeparture,
  KeptDeparture: {},
  ClosedDetails: { discard: Schema.optionalKey(Schema.Boolean) },
};

export const hasDepartureDraft = (drafts: Drafts) =>
  drafts.travel !== "clean" || drafts.preparation !== "clean";

/** An outstanding write must settle before we can explain what discarding would lose. */
export function beforeClosing(drafts: Drafts, discard = false) {
  if (drafts.travel === "saving" || drafts.preparation === "saving") return drafts;

  return !discard && hasDepartureDraft(drafts) ? { ...drafts, asking: true } : null;
}

export function departureQuestion<K, D>(drafts: Drafts, onKeep: K, onDiscard: D) {
  return {
    open: drafts.asking,
    unconfirmed: drafts.travel === "unconfirmed" || drafts.preparation === "unconfirmed",
    onKeep,
    onDiscard,
  };
}
