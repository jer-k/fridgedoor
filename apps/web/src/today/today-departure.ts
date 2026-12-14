import { PreparationItemsNoDeps } from "#components/preparation-items";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import { Departure } from "@fridgedoor/domain/calendar";
import { Member } from "@fridgedoor/domain/members";
import { PreparationChecklist } from "@fridgedoor/domain/departure-preparation";
import { Html } from "effect/ui/html";
import { AppRoute } from "../routes.ts";
import "./today-departure.css";

export function preparationForDeparture(
  {
    occurrence,
    departureInstant,
    travelMinutes,
    eventVersion,
    travelVersion,
  }: typeof Departure.Type,
  checklists: ReadonlyArray<typeof PreparationChecklist.Type>,
) {
  const key = recurrenceKey(occurrence.recurrenceId);

  return checklists.find((checklist) => {
    const { departure } = checklist;

    return (
      checklist.eventVersion === eventVersion &&
      checklist.travelVersion === travelVersion &&
      departure.title === occurrence.event.title &&
      departure.startInstant === occurrence.startInstant &&
      departure.travelMinutes === travelMinutes &&
      departure.calendarId === occurrence.event.calendarId &&
      departure.uid === occurrence.uid &&
      departure.recurrenceKey === key &&
      departure.departureInstant === departureInstant
    );
  });
}

function departureTime(instant: string, locale: string, timeZone: string) {
  const local = Temporal.Instant.from(instant).toZonedDateTimeISO(timeZone).toPlainDateTime();

  const ambiguous =
    local.toZonedDateTime(timeZone, { disambiguation: "earlier" }).offset !==
    local.toZonedDateTime(timeZone, { disambiguation: "later" }).offset;

  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    ...(ambiguous && { timeZoneName: "short" }),
  }).format(Date.parse(instant));
}

export function departureDuration(instant: string, now: string, locale: string) {
  const minutes = Math.ceil((Date.parse(instant) - Date.parse(now)) / 60_000);

  const format = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "minute",
    unitDisplay: "short",
  });

  if (minutes < 60) return `in ${format.format(minutes)}`;

  const hours = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "hour",
    unitDisplay: "short",
  });

  const wholeHours = hours.format(Math.floor(minutes / 60));
  const remaining = minutes % 60;

  return `in ${wholeHours}${remaining === 0 ? "" : ` ${format.format(remaining)}`}`;
}

export function TodayDeparture<M>(
  h: Html.H<M>,
  {
    departure,
    checklist,
    preparationWaiting,
    preparationFailed,
    locale,
    timeZone,
    now,
    members,
    taskBoardHref,
  }: {
    readonly departure: typeof Departure.Type;
    readonly checklist: typeof PreparationChecklist.Type | undefined;
    readonly preparationWaiting: boolean;
    readonly preparationFailed: boolean;
    readonly locale: string;
    readonly timeZone: string;
    readonly now: string;
    readonly members: ReadonlyArray<typeof Member.Type>;
    readonly taskBoardHref: string | undefined;
  },
) {
  return h.div
    .key("leave-by")
    .class("today-departure")
    .attrs({ role: "group", "aria-label": "Next departure" })
    .children(
      h.span
        .class("today-departure-time")
        .children(
          h.strong.children(
            "Leave by ",
            h.time
              .attr("datetime", departure.departureInstant)
              .children(departureTime(departure.departureInstant, locale, timeZone)),
          ),
          h.span
            .class("today-departure-duration")
            .children(departureDuration(departure.departureInstant, now, locale)),
        ),
      h.bdi(departure.occurrence.event.title || "Untitled event"),
      checklist !== undefined &&
        PreparationItemsNoDeps(h, {
          key: JSON.stringify([
            checklist.departure.calendarId,
            checklist.departure.uid,
            checklist.departure.recurrenceKey,
          ]),
          props: {
            checklist: preparationFailed ? null : checklist,
            members,
            taskBoardHref: taskBoardHref ?? AppRoute.Tasks.href(),
            timeZone,
            canComplete: true,
            waiting: preparationWaiting,
          },
        }),
    );
}
