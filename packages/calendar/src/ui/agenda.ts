import type { Html } from "@effect/ui/html";
import { localDay } from "../layout-dates.ts";
import type { LayoutItem } from "../layout.ts";
import {
  AgendaDef,
  AgendaMessage,
  AgendaTargetRef,
  agendaBehavior,
  dayKey,
  groupsOf,
  identity,
  isNavigationKey,
  occurrenceKey,
  occurrenceTarget,
} from "./agenda-state.ts";
import type { AgendaEvents, AgendaProps } from "./agenda-state.ts";

export { AgendaEvents, AgendaMessage, AgendaModel, AgendaProps } from "./agenda-state.ts";

const flag = (condition: boolean) => (condition ? "" : undefined);

function timeLabel(
  item: LayoutItem,
  formatter: Intl.DateTimeFormat,
  offsetFormatter: Intl.DateTimeFormat,
  labels: AgendaProps["labels"],
): string {
  const { occurrence, continuesBefore, continuesAfter } = item;

  if (!("startInstant" in occurrence)) return labels?.allDay ?? "All day";

  const start = Date.parse(occurrence.startInstant);
  const end = Date.parse(occurrence.endInstant);
  const continues = labels?.continues ?? "Continues";

  if (continuesBefore && continuesAfter) return continues;

  if (continuesBefore) return `${continues} · … – ${formatter.format(end)}`;

  if (continuesAfter) return `${formatter.format(start)} – … · ${continues}`;

  const startLabel = formatter.format(start);

  if (start === end) return startLabel;

  const offset = (instant: number) =>
    offsetFormatter.formatToParts(instant).find(({ type }) => type === "timeZoneName")?.value;

  if (offset(start) !== offset(end)) {
    return `${offsetFormatter.format(start)} – ${offsetFormatter.format(end)}`;
  }

  const endLabel = formatter.format(end);

  return startLabel === endLabel ? startLabel : `${startLabel} – ${endLabel}`;
}

/**
 * Headless agenda. Its view receives root, list and empty builders plus day
 * groups with heading, day button and event builders. Use native buttons for
 * activation and list elements for day and event grouping.
 */
export const AgendaNoDeps = AgendaDef.make({
  ...agendaBehavior,
  parts: (p, model) => {
    const { props } = p;
    const today = localDay(Date.parse(props.now), props.zone);
    const groups = groupsOf(props);

    const colours = new Map(
      props.occurrences.map(({ occurrence, colour }) => [identity(occurrence), colour]),
    );

    const dateFormatter = new Intl.DateTimeFormat(props.locale, {
      calendar: "gregory",
      dateStyle: "full",
      timeZone: "UTC",
    });

    const formatter = new Intl.DateTimeFormat(props.locale, {
      timeStyle: "short",
      timeZone: props.zone,
    });

    const offsetFormatter = new Intl.DateTimeFormat(props.locale, {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "shortOffset",
      timeZone: props.zone,
    });

    const selected =
      props.selectedOccurrence === undefined ? null : occurrenceKey(props.selectedOccurrence);

    const validTabStop = groups.some(
      ({ day, items }) =>
        dayKey(day) === model.tabStop ||
        items.some(
          ({ occurrence }) => occurrenceKey(occurrenceTarget(day, occurrence)) === model.tabStop,
        ),
    );

    const first = groups[0];
    const tabStop = first === undefined ? null : validTabStop ? model.tabStop : dayKey(first.day);

    const targetPart = (
      key: string,
      pressed: AgendaEvents,
      attrs: Parameters<Html.Tags<AgendaMessage>["button"]["attrs"]>[0],
      colour?: string,
    ) =>
      p.part("button", (b) => {
        const button = b
          .attrs({
            ...attrs,
            type: "button",
            tabindex: key === tabStop ? "0" : "-1",
            "data-focused": flag(model.focused === key),
          })
          .ref(AgendaTargetRef.at(key))
          .on("focus", AgendaMessage.FocusedTarget({ key }))
          .on("blur", AgendaMessage.BlurredTarget({ key }))
          .on("click", pressed)
          .on(
            "keydown",
            ({ key: move, alt, ctrl, meta, shift }) =>
              !alt && !ctrl && !meta && !shift && isNavigationKey(move)
                ? AgendaMessage.PressedKey({ key, move })
                : undefined,
            { preventDefault: true },
          );

        return colour === undefined
          ? button
          : button.style({
              "--fd-calendar-event-accent": colour,
              "--fd-calendar-event-bg":
                "color-mix(in srgb, var(--fd-calendar-event-accent) 12%, var(--fd-calendar-surface))",
              "--fd-calendar-event-text": "var(--fd-calendar-text)",
            });
      });

    return {
      root: p.part((b) =>
        b.attrs({
          "data-fridgedoor-calendar": "",
          "data-view": "agenda",
          "data-part": "root",
          "aria-label": props.labels?.agenda ?? "Agenda",
        }),
      ),
      list: p.part("ul", (b) => b.attrs({ "data-part": "day-list", role: "list" })),
      empty: p.part((b) => b.attr("data-part", "empty")),
      days: groups.map(({ day, items }) => {
        const headingId = p.id("day-heading", day);
        const dateLabel = dateFormatter.format(Date.parse(day));
        const isToday = day === today;
        const isSelected = day === props.selectedDay;

        return {
          day,
          label: dateLabel,
          group: p.part("li", (b) =>
            b.attrs({
              "data-part": "day",
              "data-today": flag(isToday),
            }),
          ),
          heading: p.part(["h2", "h3", "h4", "h5", "h6"], (b) =>
            b.attrs({ id: headingId, "data-part": "day-heading" }),
          ),
          button: targetPart(dayKey(day), AgendaMessage.PressedDay({ day }), {
            "data-part": "day-button",
            "data-today": flag(isToday),
            "data-selected": flag(isSelected),
            "aria-current": isToday ? "date" : undefined,
            "aria-pressed": isSelected ? "true" : "false",
            "aria-label": dateLabel,
          }),
          list: p.part("ul", (b) =>
            b.attrs({
              "data-part": "event-list",
              role: "list",
              "aria-labelledby": headingId,
            }),
          ),
          items: items.map((item) => {
            const { occurrence, allDay, continuesBefore, continuesAfter } = item;
            const target = occurrenceTarget(day, occurrence);
            const key = occurrenceKey(target);
            const isSelected = key === selected;
            const time = timeLabel(item, formatter, offsetFormatter, props.labels);
            const title = occurrence.event.title;
            const colour = colours.get(identity(occurrence));

            return {
              ...item,
              key,
              time,
              title,
              row: p.part("li", (b) => b.attr("data-part", "event-row")),
              button: targetPart(
                key,
                AgendaMessage.PressedOccurrence(target),
                {
                  "data-part": "event",
                  "data-today": flag(isToday),
                  "data-all-day": flag(allDay),
                  "data-continues-before": flag(continuesBefore),
                  "data-continues-after": flag(continuesAfter),
                  "data-selected": flag(isSelected),
                  "aria-pressed": isSelected ? "true" : "false",
                  "aria-label": `${time}, ${title}`,
                },
                colour,
              ),
              timePart: p.part((b) => b.attr("data-part", "event-time")),
              titlePart: p.part((b) => b.attr("data-part", "event-title")),
            };
          }),
        };
      }),
    };
  },
});

/** Headless Agenda with no additional domain Layers required. */
export const Agenda = AgendaNoDeps;
