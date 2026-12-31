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
import { Avatar } from "./ui/avatar.ts";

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

export function AgendaMember<M>(h: Html.H<M>, member: AgendaOwner) {
  return h.span
    .class("inline-flex max-w-full flex-wrap items-center gap-x-related gap-y-1 wrap-anywhere")
    .children(
      h.span.class("hidden sm:inline-flex").children(
        Avatar(h, {
          name: member.name,
          color: member.colour,
          size: "small",
          decorative: true,
        }),
      ),
      h.bdi.children(member.name.trim()),
    );
}

export function agendaDetailTriggerId<M>(h: Html.H<M>, event: AgendaEvents) {
  return Predicate.isTagged(event, "PressedDay")
    ? h.id("agenda-day-details", event.day)
    : h.id(
        "agenda-event-details",
        JSON.stringify([event.day, event.calendarId, event.occurrenceId]),
      );
}

export type AgendaOptions<M> = View.Child.Options<AgendaProps, AgendaEvents, M> & {
  readonly layout?: "standard" | "embedded" | "timetable";
  readonly headingLevel?: 2 | 3 | 4 | 5 | 6 | undefined;
  /** Optional decorative content for a known owner. Agenda includes the owner's name in the row label. */
  readonly renderOwner?: (owner: AgendaOwner) => View.Content<M>;
  readonly detailTriggerId?: (event: AgendaEvents) => string;
  readonly detailsPopup?: { readonly id: string; readonly triggerId?: string | undefined };
};

const list = "m-0 grid list-none p-0";

const timetableRow = "col-span-full grid grid-cols-subgrid";

const control = [
  "box-border min-h-target min-w-target max-w-full cursor-pointer touch-manipulation content-center text-start wrap-anywhere text-ink",
  "border bg-transparent font-sans text-action",
  "data-selected:border-control data-selected:bg-tint focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
  "forced-colors:data-selected:border-system-highlight forced-colors:focus-visible:outline-system-highlight",
].join(" ");

const secondaryTime = "fd-agenda-time-secondary text-caption font-normal text-muted";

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
  const separator = (symbol: string) =>
    h.span.class("@xs/agenda:hidden").attr("aria-hidden", "true").children(symbol);

  const continuation = (secondary: boolean) =>
    h.span
      .class("@xs/agenda:w-min @xs/agenda:min-w-full", secondary && secondaryTime)
      .children(continues);

  if (allDay) {
    if (!continuesBefore && !continuesAfter) return time;

    return timetable ? [time, separator("·"), continuation(true)] : `${time} · ${continues}`;
  }

  if (continuesBefore && continuesAfter) return timetable ? continuation(false) : time;

  const clock = (value: string, secondary = false) =>
    h[timetable ? "bdi" : "span"]
      .class(
        "fd-agenda-clock inline-block max-w-full whitespace-nowrap",
        secondary && secondaryTime,
      )
      .children(value);

  const dash = " – ";
  const split = continuesBefore ? time.lastIndexOf(dash) : time.indexOf(dash);

  if (split === -1) return clock(time);

  const start = time.slice(0, split);
  const end = time.slice(split + dash.length);

  if (timetable) {
    return [
      continuesBefore ? continuation(false) : clock(start),
      separator("–"),
      continuesAfter ? continuation(true) : clock(end, true),
    ];
  }

  return [
    continuesBefore ? continues : clock(start),
    dash,
    continuesAfter ? continues : clock(end),
  ];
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
    layout = "standard",
  }: AgendaOptions<M>,
) {
  const timetable = layout === "timetable";
  const embedded = layout === "embedded";

  const buttonStyle = timetable
    ? "rounded-none p-1.5 hover:bg-tint"
    : "rounded-control px-1 py-1.5 @xs/agenda:px-card-gap data-selected:inset-ring-2 data-selected:inset-ring-control";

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
          "@container/agenda box-border min-w-0 font-sans text-action text-ink",
          embedded ? "bg-transparent p-0" : "rounded-card border border-line bg-surface p-card-gap",
          layout === "standard" && "shadow-panel",
        ),
      );

      if (agenda.days.length === 0) {
        return root.children(
          agenda
            .empty(h.p.class("m-0 p-card-gap text-muted wrap-anywhere"))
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

          const marker = h.span
            .class(
              "inline-block size-[0.45em] shrink-0 rounded-full",
              timetable
                ? "me-icon align-middle"
                : "relative top-[0.4em] order-1 @xs/agenda:order-none",
              !sourceName && "hidden @xs/agenda:block",
            )
            .style({ backgroundColor: "var(--fd-calendar-event-color, var(--fd-orchard-muted))" })
            .attr("aria-hidden", "true");

          const titlePart = item
            .titlePart(h.span.class("min-w-0 font-semibold"))
            .children(timetable ? h.bdi.children(title) : title);

          const locationPart =
            location &&
            h.span
              .class("block min-w-0 text-caption text-muted")
              .attr("dir", contentDirection)
              .children(
                timetable
                  ? [
                      sourceName &&
                        h.span
                          .class("hidden @sm/agenda:inline")
                          .attr("aria-hidden", "true")
                          .children("·\u00a0"),
                      h.bdi.children(location),
                    ]
                  : location,
              );

          const ownerPart =
            sourceName &&
            h.span
              .class(
                "min-w-0 text-caption text-muted",
                !timetable && "order-2 basis-full @sm/agenda:ms-auto @sm/agenda:basis-auto",
              )
              .attrs({ "aria-hidden": "true", dir: contentDirection })
              .children(
                timetable && marker,
                owner && ownerName ? (renderOwner?.(owner) ?? ownerName) : sourceName,
              );

          return item
            .row(
              h.li
                .key(item.key)
                .class(
                  timetable && timetableRow,
                  timetable && "border-t border-line",
                  embedded && "not-first:border-t not-first:border-line",
                ),
            )
            .children(
              detailButton(
                item.button(
                  h.button.class(
                    control,
                    buttonStyle,
                    "grid w-full font-normal data-now:bg-tint",
                    layout === "standard" ? "border-line" : "border-transparent",
                    embedded && "hover:bg-tint",
                    timetable
                      ? "col-span-full grid-cols-subgrid items-baseline gap-x-icon gap-y-0"
                      : "grid-cols-[auto_minmax(0,1fr)] items-start gap-x-icon gap-y-0 @xs/agenda:grid-cols-[min(30%,9em)_auto_minmax(0,1fr)]",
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
                        timetable
                          ? "flex flex-wrap items-baseline gap-x-1 text-action font-semibold @xs/agenda:grid"
                          : "col-span-full text-caption text-muted @xs/agenda:col-span-1",
                      ),
                    )
                    .children(
                      agendaTimeContent(h, item.time, item, timetable, continues),
                      nowLabel &&
                        h.span
                          .class("block text-caption font-semibold text-accent")
                          .children(nowLabel),
                    ),
                  !timetable && marker,
                  h.span
                    .class(
                      "min-w-0",
                      timetable
                        ? "grid"
                        : "contents flex-wrap items-baseline gap-x-card-gap gap-y-0.5 @xs/agenda:flex",
                    )
                    .children(
                      timetable
                        ? [
                            titlePart,
                            (ownerPart || locationPart) &&
                              h.span
                                .class("grid items-baseline gap-x-related @sm/agenda:flex")
                                .children(ownerPart, locationPart),
                          ]
                        : [
                            h.span.class("col-span-full min-w-0").children(titlePart, locationPart),
                            ownerPart,
                          ],
                    ),
                ),
            );
        });

        return day
          .group(
            h.li
              .key(day.day)
              .class(
                "border-b-0 pb-0 not-first:border-t not-first:border-line not-first:pt-card-gap",
                timetable && timetableRow,
              ),
          )
          .children(
            day.heading(h[`h${headingLevel}`].class("col-span-full m-0 mb-1.5")).children(
              detailButton(
                day
                  .button(
                    h.button.class(
                      control,
                      buttonStyle,
                      "inline-flex flex-wrap items-baseline gap-x-related gap-y-0.5 border-transparent",
                      timetable ? "font-normal" : "font-semibold data-today:bg-tint",
                    ),
                  )
                  .attr("aria-label", isToday ? `${day.label}, ${today}` : day.label),
                AgendaEvents.PressedDay({ day: day.day }),
              ).children(
                h.time
                  .class(timetable && "font-serif text-heading font-heading text-balance")
                  .attrs({ datetime: day.day, dir: timetable ? "auto" : undefined })
                  .children(day.label),
                isToday &&
                  !embedded &&
                  h.span
                    .class("text-caption font-semibold text-accent")
                    .attr("aria-hidden", "true")
                    .children(today),
              ),
            ),
            day
              .list(
                h.ul.class(
                  list,
                  timetable ? timetableRow : "grid-cols-1",
                  layout === "standard" ? "gap-1" : "gap-y-0 gap-x-icon",
                ),
              )
              .children(events),
          );
      });

      return root.children(
        agenda
          .list(
            h.ul.class(
              list,
              "grid-cols-1 gap-y-card-gap",
              timetable &&
                "gap-x-icon @xs/agenda:grid-cols-[minmax(min(5.5em,35%),max-content)_minmax(0,1fr)]",
            ),
          )
          .children(days),
      );
    },
  });
}
