import { nowPosition, type LayoutItem } from "@fridgedoor/calendar/layout";
import type { Occurrence } from "@fridgedoor/calendar/model";
import {
  Agenda as CalendarAgenda,
  AgendaEvents,
  type AgendaProps as CalendarAgendaProps,
} from "@fridgedoor/calendar/ui";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import type { Member } from "@fridgedoor/domain/members";
import { Predicate } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { DialogTrigger, type DialogTriggerElement } from "effect/ui/kit";
import "./agenda.css";

/** The calendar display and ownership fields used by Agenda, as returned by the API. */
type AgendaCalendar = Pick<typeof StoredCalendar.Type, "ownerId"> & {
  readonly value: Pick<typeof StoredCalendar.Type.value, "id" | "name" | "colour">;
};

/** A calendar owner supplied by the household member list. */
type AgendaOwner = Pick<typeof Member.Type, "id" | "name" | "colour">;

/** Expanded occurrences, display context, and parent-controlled selection. The date range is half-open. */
export interface AgendaProps extends Omit<CalendarAgendaProps, "occurrences" | "labels"> {
  readonly occurrences: ReadonlyArray<Occurrence>;
  readonly calendars?: ReadonlyArray<AgendaCalendar>;
  readonly members?: ReadonlyArray<AgendaOwner>;
  readonly labels?: NonNullable<CalendarAgendaProps["labels"]> & {
    readonly empty?: string;
    readonly today?: string;
    readonly now?: string;
    readonly untitled?: string;
  };
}

/** A day press or an occurrence press with calendar ID, occurrence ID, and displayed date. */
export { AgendaEvents };

/** Derive the details trigger ID from the Agenda button's date and occurrence identity. */
export function agendaDetailTriggerId<M>(h: Html.H<M>, event: AgendaEvents) {
  return Predicate.isTagged(event, "PressedDay")
    ? h.id("agenda-day-details", event.day)
    : h.id(
        "agenda-event-details",
        JSON.stringify([event.day, event.calendarId, event.occurrenceId]),
      );
}

/** Render an Agenda and forward its day and occurrence presses to the parent. */
export type AgendaOptions<M> = View.Child.Options<AgendaProps, AgendaEvents, M> & {
  /** Use ruled schedule rows for the Calendar page. */
  readonly timetable?: boolean;
  /** Match day headings to their surrounding section. Defaults to h2. */
  readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
  /** Optional decorative content for a known owner. Agenda includes the owner's name in the row label. */
  readonly renderOwner?: (owner: AgendaOwner) => View.Content<M>;
  /** Assign IDs to the buttons that open a details dialog so it can return focus to them. */
  readonly detailTriggerId?: (event: AgendaEvents) => string;
  /** Link identified buttons to the popup, marking the currently expanded trigger. */
  readonly detailsPopup?: { readonly id: string; readonly triggerId?: string | undefined };
};

const hexColour = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu;

/** Keep localized clocks intact and stack the two ends of a range in timetable rows. */
function agendaTimeContent<M>(
  h: Html.H<M>,
  time: string,
  {
    allDay,
    continuesBefore,
    continuesAfter,
  }: Pick<LayoutItem, "allDay" | "continuesBefore" | "continuesAfter">,
  timetable: boolean,
  continues: string,
) {
  const continuation = (secondary: boolean) =>
    h.span
      .class("fd-agenda-continuation", secondary && "fd-agenda-time-secondary")
      .children(continues);

  if (allDay) {
    if (!continuesBefore && !continuesAfter) return time;

    return timetable ? [time, continuation(true)] : `${time} · ${continues}`;
  }

  if (continuesBefore && continuesAfter) return timetable ? continuation(false) : time;

  const clock = (value: string, secondary = false) =>
    h[timetable ? "bdi" : "span"]
      .class("fd-agenda-clock", secondary && "fd-agenda-time-secondary")
      .children(value);

  const separator = " – ";
  const split = continuesBefore ? time.lastIndexOf(separator) : time.indexOf(separator);

  if (split === -1) return clock(time);

  const start = time.slice(0, split);
  const end = time.slice(split + separator.length);

  if (timetable) {
    return [
      continuesBefore ? continuation(false) : clock(start),
      continuesAfter ? continuation(true) : clock(end, true),
    ];
  }

  return [continuesBefore ? start : clock(start), separator, continuesAfter ? end : clock(end)];
}

/**
 * Draw fridgedoor's Agenda with the calendar package's native buttons and roving focus.
 * The parent supplies current time and expanded occurrences, handles presses, and passes back selection.
 */
export function Agenda<M>(
  h: Html.H<M>,
  {
    key,
    props,
    onEmit,
    onFailure,
    renderOwner,
    detailTriggerId,
    detailsPopup,
    headingLevel = 2,
    timetable = false,
  }: AgendaOptions<M>,
) {
  const { occurrences, calendars, members, ...display } = props;
  const { labels } = display;
  const continues = labels?.continues ?? "Continues";

  const calendarsById = new Map(calendars?.map((calendar) => [calendar.value.id, calendar]));
  const membersById = new Map(members?.map((member) => [member.id, member]));
  const now = Date.parse(display.now);

  const detailButton = (button: DialogTriggerElement<M>, event: AgendaEvents) => {
    const id = detailTriggerId?.(event);

    if (id === undefined) return button;

    return detailsPopup === undefined
      ? button.id(id).attr("aria-haspopup", "dialog")
      : DialogTrigger(h, {
          element: button.id(id),
          props: { popupId: detailsPopup.id, open: detailsPopup.triggerId === id },
        });
  };

  return CalendarAgenda(h, {
    key,
    props: {
      ...display,
      occurrences: occurrences.map((occurrence) => {
        const colour = calendarsById.get(occurrence.event.calendarId)?.value.colour.trim();

        return colour && hexColour.test(colour) ? { occurrence, colour } : { occurrence };
      }),
    },
    onEmit,
    onFailure,
    view: (agenda) =>
      agenda.root(h.section.class("fd-agenda", timetable && "fd-agenda--timetable")).children(
        agenda.days.length === 0
          ? agenda.empty(h.p).children(labels?.empty ?? "No events scheduled.")
          : agenda.list(h.ul).children(
              agenda.days.map((day) => {
                const isToday = nowPosition(now, day.day, display.zone) !== undefined;
                const today = labels?.today ?? "Today";

                return day.group(h.li.key(day.day)).children(
                  day
                    .heading(h[`h${headingLevel}`])
                    .children(
                      detailButton(
                        day
                          .button(h.button)
                          .attr("aria-label", isToday ? `${day.label}, ${today}` : day.label),
                        AgendaEvents.PressedDay({ day: day.day }),
                      ).children(
                        h.time
                          .attrs({ datetime: day.day, dir: timetable ? "auto" : undefined })
                          .children(day.label),
                        isToday &&
                          h.span
                            .class("fd-agenda-today")
                            .attr("aria-hidden", "true")
                            .children(today),
                      ),
                    ),
                  day.list(h.ul).children(
                    day.items.map((item) => {
                      const { occurrence } = item;
                      const calendar = calendarsById.get(occurrence.event.calendarId);

                      const owner = calendar?.ownerId
                        ? membersById.get(calendar.ownerId)
                        : undefined;

                      const ownerName = owner?.name.trim();
                      const sourceName = ownerName || calendar?.value.name.trim();

                      const title = item.title.trim() || (labels?.untitled ?? "Untitled event");
                      const location = occurrence.event.location?.trim();

                      const time =
                        item.allDay && (item.continuesBefore || item.continuesAfter)
                          ? `${item.time} · ${continues}`
                          : item.time;

                      const nowLabel =
                        isToday &&
                        "startInstant" in occurrence &&
                        Date.parse(occurrence.startInstant) <= now &&
                        now < Date.parse(occurrence.endInstant)
                          ? (labels?.now ?? "Now")
                          : undefined;

                      const contentDirection = timetable ? "auto" : undefined;

                      const titlePart = item
                        .titlePart(h.span)
                        .children(timetable ? h.bdi.children(title) : title);

                      const locationPart =
                        location &&
                        h.span
                          .class("fd-agenda-location")
                          .attr("dir", contentDirection)
                          .children(
                            timetable
                              ? [
                                  sourceName &&
                                    h.span
                                      .class("fd-agenda-location-separator")
                                      .attr("aria-hidden", "true")
                                      .children("·\u00a0"),
                                  h.bdi.children(location),
                                ]
                              : location,
                          );

                      const ownerPart =
                        sourceName &&
                        h.span
                          .class("fd-agenda-owner")
                          .attrs({ "aria-hidden": "true", dir: contentDirection })
                          .children(
                            owner && ownerName ? (renderOwner?.(owner) ?? ownerName) : sourceName,
                          );

                      return item.row(h.li.key(item.key)).children(
                        detailButton(
                          item.button(h.button),
                          AgendaEvents.PressedOccurrence({
                            day: day.day,
                            calendarId: occurrence.event.calendarId,
                            occurrenceId: occurrence.id,
                          }),
                        )
                          .attrs({
                            "aria-label": [time, title, location, sourceName, nowLabel]
                              .filter(Boolean)
                              .join(", "),
                            "data-now": nowLabel === undefined ? undefined : "",
                          })
                          .children(
                            item
                              .timePart(h.span)
                              .children(
                                agendaTimeContent(h, item.time, item, timetable, continues),
                                nowLabel && h.span.class("fd-agenda-now").children(nowLabel),
                              ),
                            !timetable &&
                              h.span.class("fd-agenda-marker").attr("aria-hidden", "true"),
                            h.span
                              .class("fd-agenda-details")
                              .children(
                                timetable
                                  ? [
                                      titlePart,
                                      (ownerPart || locationPart) &&
                                        h.span
                                          .class("fd-agenda-event-meta")
                                          .children(ownerPart, locationPart),
                                    ]
                                  : [
                                      h.span
                                        .class("fd-agenda-event-copy")
                                        .children(titlePart, locationPart),
                                      ownerPart,
                                    ],
                              ),
                          ),
                      );
                    }),
                  ),
                );
              }),
            ),
      ),
  });
}
