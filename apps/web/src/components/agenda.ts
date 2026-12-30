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

type AgendaCalendar = Pick<typeof StoredCalendar.Type, "ownerId"> & {
  readonly value: Pick<typeof StoredCalendar.Type.value, "id" | "name" | "colour">;
};

type AgendaOwner = Pick<typeof Member.Type, "id" | "name" | "colour">;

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

export { AgendaEvents };

export function agendaDetailTriggerId<M>(h: Html.H<M>, event: AgendaEvents) {
  return Predicate.isTagged(event, "PressedDay")
    ? h.id("agenda-day-details", event.day)
    : h.id(
        "agenda-event-details",
        JSON.stringify([event.day, event.calendarId, event.occurrenceId]),
      );
}

export type AgendaOptions<M> = View.Child.Options<AgendaProps, AgendaEvents, M> & {
  readonly timetable?: boolean;
  readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
  /** Optional decorative content for a known owner. Agenda includes the owner's name in the row label. */
  readonly renderOwner?: (owner: AgendaOwner) => View.Content<M>;
  readonly detailTriggerId?: (event: AgendaEvents) => string;
  readonly detailsPopup?: { readonly id: string; readonly triggerId?: string | undefined };
};

const list = "m-0 grid list-none p-0";

const timetableRow = "col-span-full grid grid-cols-subgrid";

const control = [
  "box-border min-h-target min-w-target max-w-full cursor-pointer touch-manipulation content-center text-start wrap-anywhere text-inherit",
  "data-selected:border-control data-selected:bg-tint focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
].join(" ");

const timetableControl =
  "rounded-none hover:bg-tint forced-colors:data-selected:border-system-highlight forced-colors:focus-visible:outline-system-highlight";

const hexColour = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu;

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
      .class("w-min min-w-full", secondary && "fd-agenda-time-secondary text-muted")
      .children(continues);

  if (allDay) {
    if (!continuesBefore && !continuesAfter) return time;

    return timetable ? [time, continuation(true)] : `${time} · ${continues}`;
  }

  if (continuesBefore && continuesAfter) return timetable ? continuation(false) : time;

  const clock = (value: string, secondary = false) =>
    h[timetable ? "bdi" : "span"]
      .class(
        "fd-agenda-clock inline-block max-w-full",
        timetable && "whitespace-nowrap",
        secondary && "fd-agenda-time-secondary text-muted",
      )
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
    view: (agenda) => {
      const root = agenda.root(
        h.section.class(
          "fd-agenda box-border min-w-0 rounded-card text-ink",
          timetable && "fd-agenda--timetable @container/fd-agenda",
        ),
      );

      if (agenda.days.length === 0) {
        return root.children(
          agenda
            .empty(h.p.class("m-0 text-muted"))
            .children(labels?.empty ?? "No events scheduled."),
        );
      }

      const days = agenda.days.map((day) => {
        const isToday = nowPosition(now, day.day, display.zone) !== undefined;
        const today = labels?.today ?? "Today";

        const events = day.items.map((item) => {
          const { occurrence } = item;
          const calendar = calendarsById.get(occurrence.event.calendarId);

          const owner = calendar?.ownerId ? membersById.get(calendar.ownerId) : undefined;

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
              .class("fd-agenda-location block min-w-0 text-muted")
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
              .class("fd-agenda-owner min-w-0 text-muted")
              .attrs({ "aria-hidden": "true", dir: contentDirection })
              .children(owner && ownerName ? (renderOwner?.(owner) ?? ownerName) : sourceName);

          return item
            .row(
              h.li
                .key(item.key)
                .class(timetable && timetableRow, timetable && "border-t border-line"),
            )
            .children(
              detailButton(
                item.button(
                  h.button.class(
                    control,
                    "grid w-full data-now:bg-tint",
                    timetable && timetableControl,
                    timetable
                      ? "col-span-full grid-cols-subgrid items-baseline"
                      : "grid-cols-[min(30%,9em)_0.45em_minmax(0,1fr)] items-start rounded-control",
                  ),
                ),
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
                    .timePart(
                      h.span.class(
                        "min-w-0 tabular-nums",
                        timetable ? "grid font-semibold" : "text-muted",
                      ),
                    )
                    .children(
                      agendaTimeContent(h, item.time, item, timetable, continues),
                      nowLabel &&
                        h.span.class("fd-agenda-now block text-accent").children(nowLabel),
                    ),
                  !timetable &&
                    h.span
                      .class("fd-agenda-marker h-[0.45em] rounded-full")
                      .attr("aria-hidden", "true"),
                  h.span
                    .class(
                      "fd-agenda-details",
                      timetable ? "min-w-0" : "flex flex-wrap items-baseline",
                    )
                    .children(
                      timetable
                        ? [
                            titlePart,
                            (ownerPart || locationPart) &&
                              h.span
                                .class("fd-agenda-event-meta items-baseline text-muted")
                                .children(ownerPart, locationPart),
                          ]
                        : [h.span.class("min-w-0").children(titlePart, locationPart), ownerPart],
                    ),
                ),
            );
        });

        return day
          .group(
            h.li
              .key(day.day)
              .class(
                "border-b-0 pb-0 not-first:border-t not-first:border-line",
                timetable && timetableRow,
              ),
          )
          .children(
            day.heading(h[`h${headingLevel}`].class(timetable && "col-span-full m-0")).children(
              detailButton(
                day
                  .button(
                    h.button.class(
                      control,
                      "inline-flex flex-wrap items-baseline",
                      timetable
                        ? `${timetableControl} bg-transparent`
                        : "rounded-control data-today:bg-tint",
                    ),
                  )
                  .attr("aria-label", isToday ? `${day.label}, ${today}` : day.label),
                AgendaEvents.PressedDay({ day: day.day }),
              ).children(
                h.time
                  .class(timetable && "text-balance")
                  .attrs({ datetime: day.day, dir: timetable ? "auto" : undefined })
                  .children(day.label),
                isToday &&
                  h.span
                    .class("fd-agenda-today text-accent")
                    .attr("aria-hidden", "true")
                    .children(today),
              ),
            ),
            day.list(h.ul.class(list, timetable ? timetableRow : "grid-cols-1")).children(events),
          );
      });

      return root.children(
        agenda
          .list(
            h.ul.class(
              list,
              timetable
                ? "grid-cols-[minmax(min(5.5em,35%),max-content)_minmax(0,1fr)]"
                : "grid-cols-1",
            ),
          )
          .children(days),
      );
    },
  });
}
