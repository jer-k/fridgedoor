import { Command, Renderer, UiSchema } from "@effect/ui";
import type { Component } from "@effect/ui";
import { Html, HtmlCommand } from "@effect/ui/html";
import { Schema } from "effect";
import { agendaGroups } from "../layout.ts";
import { DateString, Occurrence, TimeZone, UtcDateTime } from "../model-entry.ts";

const OccurrenceTarget = Schema.Struct({
  day: DateString,
  calendarId: Schema.String,
  occurrenceId: Schema.String,
});

const NavigationKey = Schema.Literals([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

/** Agenda inputs. Supply second-precision now, a display zone, and an optional CSS hex colour per occurrence. */
export const AgendaProps = Schema.Struct({
  occurrences: Schema.Array(
    Schema.Struct({
      occurrence: Occurrence,
      colour: Schema.optionalKey(
        Schema.String.check(Schema.isPattern(/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i)),
      ),
    }),
  ),
  range: Schema.Struct({ from: DateString, to: DateString }),
  zone: TimeZone,
  locale: Schema.String,
  now: UtcDateTime,
  selectedDay: Schema.optionalKey(DateString),
  selectedOccurrence: Schema.optionalKey(OccurrenceTarget),
  labels: Schema.optionalKey(
    Schema.Struct({
      agenda: Schema.optionalKey(Schema.String),
      allDay: Schema.optionalKey(Schema.String),
      continues: Schema.optionalKey(Schema.String),
    }),
  ),
});

/** Decoded Agenda inputs. Selection is controlled by the consumer. */
export type AgendaProps = typeof AgendaProps.Type;

/** Agenda focus state. The last tab stop survives blur. */
export const AgendaModel = Schema.Struct({
  tabStop: Schema.NullOr(Schema.String),
  focused: Schema.NullOr(Schema.String),
});

/** Decoded roving focus state. */
export type AgendaModel = typeof AgendaModel.Type;

/** User gestures and focus changes consumed by the Agenda update. */
export const AgendaMessage = UiSchema.TaggedEnum({
  PressedDay: { day: DateString },
  PressedOccurrence: OccurrenceTarget.fields,
  FocusedTarget: { key: Schema.String },
  BlurredTarget: { key: Schema.String },
  PressedKey: { key: Schema.String, move: NavigationKey },
});

/** A decoded message consumed by Agenda. */
export type AgendaMessage = typeof AgendaMessage.Type;

/** Native presses reported to the parent. Occurrence presses identify both the occurrence and its displayed day. */
export const AgendaEvents = UiSchema.TaggedEnum({
  PressedDay: { day: DateString },
  PressedOccurrence: OccurrenceTarget.fields,
});

/** A decoded press emitted by Agenda. */
export type AgendaEvents = typeof AgendaEvents.Type;

/** Ref family for the Agenda day and event buttons. */
export const AgendaTargetRef = Renderer.ref("AgendaTarget");

/** Identify a day button within an Agenda. */
export function dayKey(day: string): string {
  return JSON.stringify([day]);
}

/** Identify an occurrence by calendar, occurrence and rendered day. */
export function occurrenceTarget(
  day: string,
  occurrence: Occurrence,
): typeof OccurrenceTarget.Type {
  return { day, calendarId: occurrence.event.calendarId, occurrenceId: occurrence.id };
}

/** Identify a rendered occurrence button within an Agenda. */
export function occurrenceKey(target: typeof OccurrenceTarget.Type): string {
  return JSON.stringify([target.day, target.calendarId, target.occurrenceId]);
}

/** Identify an occurrence independently of its rendered dates. */
export function identity(occurrence: Occurrence): string {
  return JSON.stringify([occurrence.event.calendarId, occurrence.id]);
}

/** Group Agenda inputs into visible dates. */
export function groupsOf(props: AgendaProps) {
  return agendaGroups(
    props.occurrences.map(({ occurrence }) => occurrence),
    props.range,
    props.zone,
  );
}

function destination(props: AgendaProps, key: string, move: typeof NavigationKey.Type) {
  const groups = groupsOf(props);

  const targets = groups.flatMap(({ day, items }, group) => [
    { key: dayKey(day), group },
    ...items.map(({ occurrence }) => ({
      key: occurrenceKey(occurrenceTarget(day, occurrence)),
      group,
    })),
  ]);

  const index = targets.findIndex((target) => target.key === key);
  const current = targets[index];

  if (current === undefined) return undefined;

  switch (move) {
    case "ArrowUp":
      return targets[index - 1]?.key;
    case "ArrowDown":
      return targets[index + 1]?.key;
    case "ArrowLeft":
    case "ArrowRight": {
      const group = groups[current.group + (move === "ArrowLeft" ? -1 : 1)];

      return group === undefined ? undefined : dayKey(group.day);
    }

    case "Home":
      return targets[0]?.key;
    case "End":
      return targets.at(-1)?.key;
  }
}

/** Check whether a key is handled by Agenda navigation. */
export const isNavigationKey = Schema.is(NavigationKey);

/** Shared definition used by the Agenda parts and update tests. */
export const AgendaDef = Html.component({
  name: "Agenda",
  props: AgendaProps,
  model: AgendaModel,
  message: AgendaMessage,
  events: AgendaEvents,
  restore: false,
});

/** The Agenda `init` and `update` handlers that agendaBehavior provides. */
export type AgendaBehavior = {
  readonly init: () => AgendaModel;
  readonly update: {
    readonly [Tag in AgendaMessage["_tag"]]: (
      context: Component.Update<AgendaModel, AgendaMessage, AgendaEvents, AgendaProps>,
      message: Extract<AgendaMessage, { readonly _tag: Tag }>,
    ) => AgendaModel | Component.Step<AgendaModel, AgendaMessage, AgendaEvents>;
  };
};

/** Agenda interaction logic, independent of the consumer's markup. */
export const agendaBehavior: AgendaBehavior = {
  init: () => ({ tabStop: null, focused: null }),
  update: {
    PressedDay: ($, { day }) => $.emit(AgendaEvents.PressedDay({ day })),
    PressedOccurrence: ($, { day, calendarId, occurrenceId }) =>
      $.emit(AgendaEvents.PressedOccurrence({ day, calendarId, occurrenceId })),
    FocusedTarget: ($, { key }) => $.evolve({ tabStop: key, focused: key }),
    BlurredTarget: ($, { key }) =>
      $.model.focused === key ? $.evolve({ focused: null }) : $.model,
    PressedKey: ($, { key, move }) => {
      const target = destination($.props, key, move);

      return target === undefined || target === key
        ? $.model
        : $.run(HtmlCommand.Focus.make({ ref: AgendaTargetRef.at(target) }).pipe(Command.asNoop));
    },
  },
};
