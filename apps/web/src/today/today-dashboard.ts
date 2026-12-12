import { Agenda, AgendaEvents } from "#components/agenda";
import { MemberAvatar } from "#components/member-avatar";
import { UpNextCard } from "#components/up-next-card";
import { ListCalendars, ListEventOccurrences } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { UtcDateTime, type Occurrence } from "@fridgedoor/calendar/model";
import { Effect, Layer, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { Api } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { occurrencesOnDay, projectToday, todayRange } from "./day-projection.ts";
import orchardLandscape from "./orchard-landscape.svg?url";
import { todayClockMessageFields, todayClockSubscriptions } from "./today-clock.ts";
import "./today.css";

const OrchardIllustration = <M>(h: Html.H<M>) =>
  h.img.class("today-orchard").attrs({
    src: orchardLandscape,
    alt: "",
    "aria-hidden": "true",
    width: "480",
    height: "264",
  });

const DayFields = AgendaEvents.cases.PressedDay.fields;

const OccurrenceFields = AgendaEvents.cases.PressedOccurrence.fields;

const Selection = UiSchema.TaggedEnum({
  Day: { day: DayFields.day },
  Occurrence: {
    day: OccurrenceFields.day,
    calendarId: OccurrenceFields.calendarId,
    occurrenceId: OccurrenceFields.occurrenceId,
  },
});

const Message = UiSchema.TaggedEnum({
  ...todayClockMessageFields,
  ReceivedHouseholdChange: {},
  ClickedRetry: {},
  ReceivedOccurrences: {},
  PressedAgendaDay: { day: DayFields.day },
  PressedEvent: {
    day: OccurrenceFields.day,
    calendarId: OccurrenceFields.calendarId,
    occurrenceId: OccurrenceFields.occurrenceId,
  },
  ClosedDetails: {},
});

export class RefreshToday extends Command.Service<RefreshToday>()("today/RefreshToday", {
  args: {},
  invalidates: () => [ListEventOccurrences, ListCalendars, ListMembers],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

const sameOccurrence = (event: Occurrence, selection: typeof Selection.cases.Occurrence.Type) =>
  event.event.calendarId === selection.calendarId && event.id === selection.occurrenceId;

const eventTitle = ({ event }: Occurrence) => event.title.trim() || "Untitled event";

function eventTime(occurrence: Occurrence, locale: string, timeZone: string) {
  if ("startInstant" in occurrence) {
    const format = new Intl.DateTimeFormat(locale, {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "shortOffset",
    });

    return format.formatRange(
      Date.parse(occurrence.startInstant),
      Date.parse(occurrence.endInstant),
    );
  }

  const { start, end } = occurrence;
  const last = Temporal.PlainDate.from(end.value).subtract({ days: 1 }).toString();
  const format = new Intl.DateTimeFormat(locale, { timeZone: "UTC", dateStyle: "medium" });

  return `All day · ${format.formatRange(Date.parse(start.value), Date.parse(last < start.value ? start.value : last))}`;
}

function Details(
  h: Html.H<typeof Message.Type>,
  details: { readonly title: string; readonly content: View.Content<typeof Message.Type> } | null,
) {
  return Dialog(h, {
    props: { open: details !== null },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => Message.ClosedDetails(),
      Settled: () => undefined,
    },
    view: (dialog) =>
      dialog
        .portal(h.div)
        ?.children(
          dialog.backdrop(h.div.class("today-backdrop")),
          dialog
            .viewport(h.div.class("today-viewport"))
            .children(
              dialog
                .popup(h.div.class("today-details"))
                .children(
                  dialog.title(h.h2).children(details?.title),
                  details?.content,
                  dialog
                    .initialFocus(dialog.close(h.button.class("today-action")))
                    .children("Close"),
                ),
            ),
        ) ?? View.text(""),
  });
}

export const TodayDashboardNoDeps = Html.component({
  name: "TodayDashboard",
  props: Schema.Struct({
    timeZone: Schema.String,
    locale: Schema.String,
    density: Schema.optional(Schema.Literal("wall")),
  }),
  model: Schema.Struct({
    visible: Schema.Boolean,
    now: Schema.NullOr(UtcDateTime),
    selection: Schema.NullOr(Selection),
  }),
  message: Message,
  restore: false,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
    occurrences: {
      query: ListEventOccurrences,
      args: ({ model, props }) =>
        model.now === null ? undefined : todayRange(model.now, props.timeZone).query,
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? Message.ReceivedOccurrences()
          : undefined,
    },
  },
}).make({
  init: () => ({ visible: false, now: null, selection: null }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible, now: visible ? $.model.now : null }),
    SampledTodayClock: ($, { now }) => {
      const { selection } = $.model;
      const day = todayRange(now, $.props.timeZone).dates.from;

      return $.evolve({ now, selection: selection?.day === day ? selection : null });
    },
    ReceivedHouseholdChange: ($) => $.run(RefreshToday.make({})),
    ClickedRetry: ($) => $.run(RefreshToday.make({})),
    ReceivedOccurrences: ($) => {
      const { selection } = $.model;
      const result = $.queries.occurrences;

      return selection?._tag === "Occurrence" &&
        AsyncResult.isSuccess(result) &&
        !result.value.some((occurrence) => sameOccurrence(occurrence, selection))
        ? $.evolve({ selection: null })
        : $.model;
    },
    PressedAgendaDay: ($, { day }) => $.evolve({ selection: Selection.Day({ day }) }),
    PressedEvent: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({ selection: Selection.Occurrence({ day, calendarId, occurrenceId }) }),
    ClosedDetails: ($) => $.evolve({ selection: null }),
  },
  subscriptions: ({ model }) => [
    ...todayClockSubscriptions(model.visible),
    model.visible &&
      model.now !== null &&
      Subscription.make(
        "household-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
      ),
  ],
  view: (h, { now, selection }) => {
    const { timeZone, locale, density } = h.props;
    const { calendars, members, occurrences } = h.queries;
    const range = now === null ? null : todayRange(now, timeZone);
    const wall = density === "wall";
    const date = now === null ? null : new Date(now);

    const dateLabel =
      date === null
        ? null
        : new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone }).format(date);

    const clockLabel =
      date === null
        ? null
        : new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone }).format(date);

    const calendar = () => {
      if (
        AsyncResult.isFailure(occurrences) ||
        AsyncResult.isFailure(calendars) ||
        AsyncResult.isFailure(members)
      ) {
        return h.div
          .class("today-feedback")
          .children(
            h.p.attr("role", "alert").children("Couldn’t load today’s calendar."),
            h.button
              .class("today-action")
              .on("click", Message.ClickedRetry())
              .children("Try again"),
          );
      }

      if (
        now === null ||
        range === null ||
        !AsyncResult.isSuccess(occurrences) ||
        !AsyncResult.isSuccess(calendars) ||
        !AsyncResult.isSuccess(members)
      ) {
        return h.p
          .class("today-feedback")
          .attr("role", "status")
          .children("Loading today’s calendar…");
      }

      const day = range.dates.from;
      const all = occurrencesOnDay(occurrences.value, range);
      const schedule = wall ? projectToday(all, now, range) : null;
      const hero = schedule?.hero ?? null;

      const ownerOf = (calendarId: string) => {
        const calendar = calendars.value.find(({ value }) => value.id === calendarId);

        return members.value.find(({ id }) => id === calendar?.ownerId);
      };

      const selected =
        selection?._tag === "Occurrence" && selection.day === day ? selection : undefined;

      const occurrence =
        selected === undefined ? undefined : all.find((item) => sameOccurrence(item, selected));

      const owner = hero === null ? undefined : ownerOf(hero.event.calendarId);
      const agendaOccurrences = schedule?.remaining ?? all;

      const empty =
        all.length === 0
          ? "Nothing is scheduled today."
          : schedule?.status === "finished"
            ? "Today’s events have finished."
            : "No other events today.";

      return h.div.class("today-calendar").children(
        hero !== null &&
          h.div.class("today-hero").children(
            h.div.class("today-hero-copy").children(
              UpNextCard(h, { occurrence: hero, now: Date.parse(now), timeZone, locale, owner }),
              h.div.class("today-hero-action").children(
                owner && MemberAvatar(h, { member: owner, size: "compact", decorative: true }),
                h.button
                  .class("today-action")
                  .attr("aria-haspopup", "dialog")
                  .on(
                    "click",
                    Message.PressedEvent({
                      day,
                      calendarId: hero.event.calendarId,
                      occurrenceId: hero.id,
                    }),
                  )
                  .children("View event details"),
              ),
            ),
            OrchardIllustration(h),
          ),
        h.section
          .class("today-agenda")
          .attr("aria-labelledby", "today-agenda-heading")
          .children(
            h.h2
              .attr("id", "today-agenda-heading")
              .children(wall ? "Remaining today" : "On the calendar"),
            Agenda(h, {
              props: {
                occurrences: agendaOccurrences,
                calendars: calendars.value,
                members: members.value,
                range: range.dates,
                now,
                zone: timeZone,
                locale,
                labels: { empty },
                ...(selected && { selectedOccurrence: selected }),
              },
              onEmit: {
                PressedDay: Message.PressedAgendaDay,
                PressedOccurrence: Message.PressedEvent,
              },
              renderOwner: (member) =>
                h.span
                  .class("today-agenda-member")
                  .children(
                    MemberAvatar(h, { member, size: "compact", decorative: true }),
                    h.bdi.children(member.name.trim()),
                  ),
            }),
          ),
        Details(
          h,
          occurrence === undefined
            ? selection?._tag === "Day" && selection.day === day
              ? {
                  title: `Schedule for ${dateLabel}`,
                  content: h.p.children(
                    `${all.length} scheduled · ${all.filter((item) => !("startInstant" in item)).length} all day`,
                  ),
                }
              : null
            : {
                title: eventTitle(occurrence),
                content: h.div
                  .class("today-event-details")
                  .children(
                    h.p.children(eventTime(occurrence, locale, timeZone)),
                    occurrence.event.location?.trim() &&
                      h.p.attr("dir", "auto").children(occurrence.event.location),
                    occurrence.event.description?.trim() &&
                      h.p.attr("dir", "auto").children(occurrence.event.description),
                  ),
              },
        ),
      );
    };

    return h.section
      .class("today-dashboard")
      .attr("data-density", density ?? "standard")
      .children(
        h.header
          .class("today-overview")
          .children(
            h.div
              .class("today-overview-copy")
              .children(
                h.h1("Today"),
                range &&
                  h.time
                    .class("today-overview-date")
                    .attr("datetime", range.dates.from)
                    .children(dateLabel),
                now &&
                  h.time
                    .class("today-clock")
                    .attrs({ datetime: now, "aria-live": "off" })
                    .children(clockLabel),
              ),
            !wall && OrchardIllustration(h),
          ),
        calendar(),
      );
  },
});

export const TodayDashboard = TodayDashboardNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListCalendars.layer,
      ListEventOccurrences.layer,
      ListMembers.layer,
      HouseholdChanges.layer,
      RefreshToday.layer,
    ).pipe(Layer.provide(Api.layer)),
  ),
);
