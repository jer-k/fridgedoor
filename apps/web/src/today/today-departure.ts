import { CalendarDetails, calendarDetailsId } from "#components/calendar-details";
import { PreparationItems } from "#components/preparation-items";
import { recurrenceKey } from "@fridgedoor/calendar/model";
import { Departure, Member } from "@fridgedoor/domain/calendar";
import { PreparationChecklist } from "@fridgedoor/domain/departure-preparation";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DialogTrigger } from "effect/ui/kit";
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

const Message = UiSchema.TaggedEnum({ OpenedPreparation: {}, ClosedPreparation: {} });

const PreparationDetails = Html.component({
  name: "TodayDeparturePreparation",
  props: Schema.Struct({
    checklist: PreparationChecklist,
    members: Schema.Array(Member),
    taskBoardHref: Schema.String,
  }),
  model: Schema.Boolean,
  message: Message,
  restore: false,
}).make({
  init: () => false,
  update: { OpenedPreparation: () => true, ClosedPreparation: () => false },
  view: (h, open) => {
    const {
      checklist: { departure, items, progress },
      members,
      taskBoardHref,
    } = h.props;

    const triggerId = h.id("today-preparation-trigger");
    const total = progress.pending + progress.done + progress.skipped;
    const skipped = progress.skipped === 0 ? "" : ` · ${progress.skipped} skipped`;

    return h.div.class("today-preparation").children(
      DialogTrigger(h, {
        element: h.button.id(triggerId).class("today-action today-preparation-trigger"),
        props: { popupId: calendarDetailsId(h), open },
        onPress: Message.OpenedPreparation(),
      }).children(`Prep: ${progress.done}/${total} done${skipped}`),
      CalendarDetails(
        h,
        open
          ? {
              title: "Departure preparation",
              content: h.div
                .class("today-preparation-details")
                .children(
                  h.p.children(h.bdi(departure.title || "Untitled event")),
                  PreparationItems(h, items, members),
                  h.a.class("today-action").attr("href", taskBoardHref).children("Open Tasks"),
                ),
            }
          : null,
        Message.ClosedPreparation(),
        triggerId,
      ),
    );
  },
});

export function TodayDeparture<M>(
  h: Html.H<M>,
  {
    departure,
    checklist,
    locale,
    timeZone,
    now,
    members,
    taskBoardHref,
  }: {
    readonly departure: typeof Departure.Type;
    readonly checklist: typeof PreparationChecklist.Type | undefined;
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
        PreparationDetails(h, {
          key: JSON.stringify([
            checklist.departure.calendarId,
            checklist.departure.uid,
            checklist.departure.recurrenceKey,
          ]),
          props: { checklist, members, taskBoardHref: taskBoardHref ?? AppRoute.Tasks.href() },
        }),
    );
}
