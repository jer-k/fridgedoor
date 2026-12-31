import { type ZoneReview } from "#domain/household/zone-review";
import {
  type PreparationMissing,
  PreparationItemsNoDeps,
} from "#calendars/components/preparation-items";
import { Row } from "#components/ui/row";
import { Text } from "#components/ui/text";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import { Departure } from "@fridgedoor/domain/calendar";
import { Member } from "@fridgedoor/domain/members";
import { PreparationChecklist } from "@fridgedoor/domain/departure-preparation";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { AppRoute } from "#routes";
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
    displayedChecklist,
    isUpcoming,
    zoneReview,
    preparationWaiting,
    preparationReadOnly,
    preparationMissing,
    preparationFeedback,
    locale,
    timeZone,
    now,
    members,
    taskBoardHref,
    onOpened,
    onClosed,
  }: {
    readonly departure: typeof Departure.Type;
    readonly checklist: typeof PreparationChecklist.Type | undefined;
    readonly displayedChecklist: typeof PreparationChecklist.Type | undefined;
    readonly isUpcoming: boolean;
    readonly zoneReview: typeof ZoneReview.Type | undefined;
    readonly preparationWaiting: boolean;
    readonly preparationReadOnly: boolean;
    readonly preparationMissing: typeof PreparationMissing.Type | undefined;
    readonly preparationFeedback: View.Input<M>;
    readonly locale: string;
    readonly timeZone: string;
    readonly now: string | null;
    readonly members: ReadonlyArray<typeof Member.Type>;
    readonly taskBoardHref: string | undefined;
    readonly onOpened: M | undefined;
    readonly onClosed: M;
  },
) {
  const timing =
    isUpcoming &&
    now !== null &&
    Row(h, {
      gap: "xsmall",
      align: "baseline",
      children: [
        Text(h, {
          element: h.strong,
          strong: true,
          tone: "accent",
          children: [
            "Leave by ",
            h.time
              .class("today-departure-clock")
              .attr("datetime", departure.departureInstant)
              .children(departureTime(departure.departureInstant, locale, timeZone)),
          ],
        }),
        Text(h, {
          size: "caption",
          tone: "muted",
          numbers: true,
          children: [departureDuration(departure.departureInstant, now, locale)],
        }),
      ],
    });

  return h.div
    .key("leave-by")
    .class("today-departure")
    .attrs({ role: "group", "aria-label": isUpcoming ? "Next departure" : "Selected departure" })
    .children(
      Row(h, {
        gap: "small",
        children: [
          timing,
          Text(h, {
            children: [
              h.bdi
                .class("today-summary-name")
                .children(departure.occurrence.event.title || "Untitled event"),
            ],
          }),
          preparationFeedback,
          displayedChecklist !== undefined &&
            PreparationItemsNoDeps(h, {
              key: JSON.stringify([
                displayedChecklist.departure.calendarId,
                displayedChecklist.departure.uid,
                displayedChecklist.departure.recurrenceKey,
              ]),
              onEmit: {
                Opened: () => onOpened,
                Closed: () => onClosed,
                RequestedUnlink: () => undefined,
              },
              props: {
                checklist: checklist ?? null,
                members,
                taskBoardHref: taskBoardHref ?? AppRoute.Tasks.href(),
                timeZone,
                zoneReview,
                canComplete: isUpcoming && checklist !== undefined,
                waiting: preparationWaiting,
                readOnly: preparationReadOnly,
                missing: preparationMissing,
              },
            }),
        ],
      }),
    );
}
