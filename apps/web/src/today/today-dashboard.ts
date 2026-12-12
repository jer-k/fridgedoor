import { Agenda, AgendaEvents } from "#components/agenda";
import { ChoreProgressCard } from "#components/chore-progress-card";
import { MemberAvatar } from "#components/member-avatar";
import { MemberPicker, MemberPickerEvents } from "#components/member-picker";
import { UpNextCard } from "#components/up-next-card";
import { ListCalendars, ListEventOccurrences } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { ListTaskOccurrences } from "#queries/task-board";
import { UtcDateTime, type Occurrence } from "@fridgedoor/calendar/model";
import { Id, type Member } from "@fridgedoor/domain/calendar";
import { TaskCompletionTarget, TaskOccurrenceQuery } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Option, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { Api } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { nextBoardRefresh } from "../tasks/board-time.ts";
import { CompletionWriteError, writeTaskCompletion } from "../tasks/task-completion.ts";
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

const MemberFilter = MemberPickerEvents.cases.PickedMember.fields.memberId;

const Selection = UiSchema.TaggedEnum({
  Day: { day: DayFields.day, memberId: MemberFilter },
  Occurrence: {
    day: OccurrenceFields.day,
    calendarId: OccurrenceFields.calendarId,
    occurrenceId: OccurrenceFields.occurrenceId,
    memberId: MemberFilter,
  },
});

const ChoreWriteFailure = Schema.Struct({
  slotId: Schema.String,
  reason: CompletionWriteError,
});

export const TodayFilterEvents = UiSchema.TaggedEnum({
  PickedMember: { memberId: MemberFilter },
  UnavailableMember: { memberId: Id },
});

const Message = UiSchema.TaggedEnum({
  ...todayClockMessageFields,
  ReceivedHouseholdChange: {},
  PickedMember: { memberId: MemberFilter },
  UnavailableMember: { memberId: Id },
  ChangedDetailFilter: {},
  ClickedRetry: {},
  ClickedMembersRetry: {},
  ClickedChoresRetry: {},
  ToggledChore: { day: DayFields.day, target: TaskCompletionTarget, checked: Schema.Boolean },
  SavedChore: { slotId: Schema.String },
  FailedChoreWrite: { day: DayFields.day, ...ChoreWriteFailure.fields },
  DismissedChoreError: {},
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
  args: { area: Schema.Literals(["all", "calendar", "chores", "members"]) },
  invalidates: ({ area }) =>
    area === "members"
      ? [ListMembers]
      : [
          ...(area === "chores" ? [] : [ListEventOccurrences, ListCalendars, ListMembers]),
          ...(area === "calendar" ? [] : [ListTaskOccurrences]),
        ],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class WriteTodayChore extends Command.Service<WriteTodayChore>()("today/WriteTodayChore", {
  args: {
    slotId: Schema.String,
    target: TaskCompletionTarget,
    status: Schema.Literals(["done", "undo"]),
    timeZone: TaskOccurrenceQuery.fields.timeZone,
  },
  success: Schema.Void,
  error: CompletionWriteError,
  mode: "queue",
  group: ["slotId"],
  invalidates: () => [ListTaskOccurrences],
}) {
  static readonly layer = this.toLayer(
    Effect.map(Api, (api) => (args) => writeTaskCompletion(api, args)),
  );
}

const choreSlotId = ({ taskId, occurrenceKey, partOfDay, memberId }: TaskCompletionTarget) =>
  JSON.stringify([taskId, occurrenceKey, partOfDay, memberId ?? null]);

type Roster = ReadonlyArray<typeof Member.Type>;

const hasMember = (members: Roster, memberId: string) => members.some(({ id }) => id === memberId);

const isUnavailableMember = (members: AsyncResult.AsyncResult<Roster, unknown>, memberId: string) =>
  AsyncResult.isSuccess(members) && !members.waiting && !hasMember(members.value, memberId);

function todayQuery({
  model: { now },
  props: { timeZone, memberId },
  queries: { members },
}: {
  readonly model: { readonly now: string | null };
  readonly props: { readonly timeZone: string; readonly memberId?: string | undefined };
  readonly queries: { readonly members: AsyncResult.AsyncResult<Roster, unknown> };
}): typeof TaskOccurrenceQuery.Type | undefined {
  if (now === null) return undefined;

  const { query } = todayRange(now, timeZone);

  if (memberId === undefined) return query;

  return Option.exists(AsyncResult.value(members), (roster) => hasMember(roster, memberId))
    ? { ...query, members: [memberId] }
    : undefined;
}

function showsChoreSlot(slotMemberId: string | null, memberId: string | null, roster?: Roster) {
  if (slotMemberId === null) return true;

  return memberId === null
    ? roster === undefined || hasMember(roster, slotMemberId)
    : slotMemberId === memberId;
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
    memberId: Schema.optional(Id),
    taskBoardHref: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    visible: Schema.Boolean,
    now: Schema.NullOr(UtcDateTime),
    day: Schema.NullOr(DayFields.day),
    selection: Schema.NullOr(Selection),
    pendingChores: Schema.Array(Schema.String),
    choreError: Schema.NullOr(ChoreWriteFailure),
  }),
  message: Message,
  events: TodayFilterEvents,
  restore: false,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
    chores: {
      query: ListTaskOccurrences,
      args: todayQuery,
      dropPrevious: true,
    },
    occurrences: {
      query: ListEventOccurrences,
      args: todayQuery,
      dropPrevious: true,
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? Message.ReceivedOccurrences()
          : undefined,
    },
  },
}).make({
  init: () => ({
    visible: false,
    now: null,
    day: null,
    selection: null,
    pendingChores: [],
    choreError: null,
  }),
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible, now: visible ? $.model.now : null }),
    SampledTodayClock: ($, { now }) => {
      const { selection, day: previousDay, now: previous, choreError } = $.model;
      const { timeZone } = $.props;
      const day = todayRange(now, timeZone).dates.from;

      const next = $.evolve({
        now,
        day,
        selection: selection?.day === day ? selection : null,
        choreError: previousDay === day ? choreError : null,
      });

      const chores = AsyncResult.getOrElse($.queries.chores, () => []);

      return previous !== null &&
        previousDay === day &&
        Date.parse(now) >= nextBoardRefresh(Date.parse(previous), timeZone, chores)
        ? next.run(RefreshToday.make({ area: "chores" }))
        : next;
    },
    ReceivedHouseholdChange: ($) => $.run(RefreshToday.make({ area: "all" })),
    PickedMember: ($, { memberId }) => {
      const roster = AsyncResult.value($.queries.members);

      if (memberId !== null && !Option.exists(roster, (members) => hasMember(members, memberId)))
        return $.model;

      return memberId === ($.props.memberId ?? null)
        ? $.model
        : $.evolve({ selection: null }).emit(TodayFilterEvents.PickedMember({ memberId }));
    },
    UnavailableMember: ($, { memberId }) =>
      memberId === $.props.memberId && isUnavailableMember($.queries.members, memberId)
        ? $.emit(TodayFilterEvents.UnavailableMember({ memberId }))
        : $.model,
    ChangedDetailFilter: ($) => {
      const { selection } = $.model;

      return selection === null || selection.memberId === ($.props.memberId ?? null)
        ? $.model
        : $.evolve({ selection: null });
    },
    ClickedRetry: ($) => $.run(RefreshToday.make({ area: "calendar" })),
    ClickedMembersRetry: ($) => $.run(RefreshToday.make({ area: "members" })),
    ClickedChoresRetry: ($) => $.run(RefreshToday.make({ area: "chores" })),
    ToggledChore: ($, { day, target, checked }) => {
      const result = $.queries.chores;
      const { pendingChores, choreError } = $.model;
      const slotId = choreSlotId(target);
      const memberId = target.memberId ?? null;
      const roster = Option.getOrUndefined(AsyncResult.value($.queries.members));

      if (
        !AsyncResult.isSuccess(result) ||
        $.model.day !== day ||
        pendingChores.includes(slotId) ||
        !showsChoreSlot(memberId, $.props.memberId ?? null, roster)
      )
        return $.model;

      const occurrence = result.value.find(
        (item) =>
          item.taskId === target.taskId &&
          item.occurrenceKey === target.occurrenceKey &&
          item.partOfDay === target.partOfDay,
      );

      const slot = occurrence?.slots.find((slot) => slot.memberId === memberId);

      if (checked ? slot?.status !== "pending" && slot?.status !== "late" : slot?.status !== "done")
        return $.model;

      return $.evolve({
        pendingChores: [...pendingChores, slotId],
        choreError: choreError?.slotId === slotId ? null : choreError,
      }).run(
        WriteTodayChore.make({
          slotId,
          target,
          status: checked ? "done" : "undo",
          timeZone: $.props.timeZone,
        }).pipe(
          Command.match({
            onSuccess: () => Message.SavedChore({ slotId }),
            onFailure: (reason) => Message.FailedChoreWrite({ day, slotId, reason }),
          }),
          Command.afterRefetch("Infinity"),
        ),
      );
    },
    SavedChore: ($, { slotId }) =>
      $.evolve({ pendingChores: $.model.pendingChores.filter((id) => id !== slotId) }),
    FailedChoreWrite: ($, { day, slotId, reason }) =>
      $.evolve({
        pendingChores: $.model.pendingChores.filter((id) => id !== slotId),
        choreError: $.model.day === day ? { slotId, reason } : $.model.choreError,
      }),
    DismissedChoreError: ($) => $.evolve({ choreError: null }),
    ReceivedOccurrences: ($) => {
      const { selection } = $.model;
      const result = $.queries.occurrences;

      return selection?._tag === "Occurrence" &&
        AsyncResult.isSuccess(result) &&
        !result.value.some((occurrence) => sameOccurrence(occurrence, selection))
        ? $.evolve({ selection: null })
        : $.model;
    },
    PressedAgendaDay: ($, { day }) =>
      $.evolve({ selection: Selection.Day({ day, memberId: $.props.memberId ?? null }) }),
    PressedEvent: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({
        selection: Selection.Occurrence({
          day,
          calendarId,
          occurrenceId,
          memberId: $.props.memberId ?? null,
        }),
      }),
    ClosedDetails: ($) => $.evolve({ selection: null }),
  },
  subscriptions: ({ model, props, queries: { members } }) => [
    ...todayClockSubscriptions(model.visible),
    model.visible &&
      model.now !== null &&
      Subscription.make(
        "household-changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
      ),
    props.memberId !== undefined &&
      isUnavailableMember(members, props.memberId) &&
      Subscription.make("unavailable-member", props.memberId, (memberId) =>
        Stream.succeed(Message.UnavailableMember({ memberId })),
      ),
    model.selection !== null &&
      model.selection.memberId !== (props.memberId ?? null) &&
      Subscription.make("changed-detail-filter", Stream.succeed(Message.ChangedDetailFilter())),
  ],
  view: (h, { now, selection: storedSelection, pendingChores, choreError }) => {
    const { timeZone, locale, density, taskBoardHref } = h.props;
    const memberId = h.props.memberId ?? null;
    const selection = storedSelection?.memberId === memberId ? storedSelection : null;
    const { calendars, members, occurrences } = h.queries;
    const chores = h.queries.chores;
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

    const roster = Option.getOrUndefined(AsyncResult.value(members));

    const choreRows = Option.getOrUndefined(AsyncResult.value(chores))?.map((occurrence) => ({
      ...occurrence,
      slots: occurrence.slots.filter((slot) => showsChoreSlot(slot.memberId, memberId, roster)),
    }));

    const choreLoadError = AsyncResult.isFailure(chores)
      ? h.div
          .key("chore-load-error")
          .class("today-chore-message")
          .children(
            h.p.attr("role", "alert").children("Couldn’t load today’s chores."),
            h.button
              .class("today-action")
              .disabled(chores.waiting)
              .on("click", Message.ClickedChoresRetry())
              .children("Retry chores"),
          )
      : null;

    const choreWriteError =
      choreError === null || range === null
        ? null
        : h.div
            .key("chore-write-error")
            .class("today-chore-message")
            .children(
              h.p
                .attr("role", "alert")
                .children(
                  choreError.reason === "conflict"
                    ? "This chore changed on another device. Check its current status before trying again."
                    : "Couldn’t save the chore change. Try its checkbox again.",
                ),
              h.button
                .class("today-action")
                .on("click", Message.DismissedChoreError())
                .children("Dismiss"),
            );

    const choresCard =
      choreRows === undefined || range === null
        ? h.section
            .class("today-feedback")
            .attr("aria-label", "Chores")
            .children(
              h.h2.children("Chores"),
              choreLoadError ?? h.p.attr("role", "status").children("Loading today’s chores…"),
              choreWriteError,
            )
        : ChoreProgressCard(h, {
            occurrences: choreRows,
            unfinishedFirst: wall,
            members: roster ?? [],
            onToggle: (target, checked) =>
              Message.ToggledChore({ day: range.dates.from, target, checked }),
            isPending: (target) => pendingChores.includes(choreSlotId(target)),
            readOnly: !AsyncResult.isSuccess(chores),
            feedback: [choreLoadError, choreWriteError],
            taskBoardHref,
          });

    const supportingCards = (agenda: View.Content<typeof Message.Type>) =>
      h.div
        .key("today-supporting")
        .class("today-supporting")
        .children(agenda, h.div.key("today-chores").class("today-chores").children(choresCard));

    const calendarFeedback = (agenda: View.Content<typeof Message.Type>) =>
      h.div.class("today-calendar").children(supportingCards(agenda));

    const calendar = () => {
      if (AsyncResult.isFailure(members)) {
        const retryMembers = h.div.class("today-feedback").children(
          h.p.attr("role", "alert").children("Couldn’t load household members."),
          h.button
            .class("today-action")
            .disabled(members.waiting)
            .on("click", Message.ClickedMembersRetry())
            .children("Retry members"),
          memberId !== null &&
            h.button
              .class("today-action")
              .on("click", Message.PickedMember({ memberId: null }))
              .children("Show everyone"),
        );

        return memberId !== null && (roster === undefined || !hasMember(roster, memberId))
          ? retryMembers
          : calendarFeedback(retryMembers);
      }

      if (AsyncResult.isFailure(occurrences) || AsyncResult.isFailure(calendars)) {
        return calendarFeedback(
          h.div
            .class("today-feedback")
            .children(
              h.p.attr("role", "alert").children("Couldn’t load today’s calendar."),
              h.button
                .class("today-action")
                .on("click", Message.ClickedRetry())
                .children("Try again"),
            ),
        );
      }

      if (
        now === null ||
        range === null ||
        !AsyncResult.isSuccess(occurrences) ||
        !AsyncResult.isSuccess(calendars) ||
        !AsyncResult.isSuccess(members)
      ) {
        return calendarFeedback(
          h.p.class("today-feedback").attr("role", "status").children("Loading today’s calendar…"),
        );
      }

      const day = range.dates.from;
      const rosterById = new Map(members.value.map((member) => [member.id, member]));

      const calendarOwners = new Map(
        calendars.value.map(({ value, ownerId }) => [value.id, ownerId]),
      );

      const visibleOccurrences = occurrences.value.filter(({ event }) => {
        const ownerId = calendarOwners.get(event.calendarId);

        return memberId === null
          ? ownerId !== undefined && (ownerId === null || rosterById.has(ownerId))
          : ownerId === memberId;
      });

      const all = occurrencesOnDay(visibleOccurrences, range);
      const schedule = wall ? projectToday(all, now, range) : null;
      const hero = schedule?.hero ?? null;

      const ownerOf = (calendarId: string) => {
        const ownerId = calendarOwners.get(calendarId);

        return ownerId == null ? undefined : rosterById.get(ownerId);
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
            OrchardIllustration(h),
          ),
        supportingCards(
          h.section
            .class("today-agenda")
            .attr("aria-labelledby", "today-agenda-heading")
            .children(
              h.h2
                .attr("id", "today-agenda-heading")
                .children(wall ? "Remaining today" : "On the calendar"),
              Agenda(h, {
                headingLevel: 3,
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
        h.header.class("today-overview").children(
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
          roster &&
            roster.length > 0 &&
            MemberPicker(h, {
              props: { members: roster, value: memberId },
              onEmit: { PickedMember: Message.PickedMember },
            }),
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
      ListTaskOccurrences.layer,
      HouseholdChanges.layer,
      RefreshToday.layer,
      WriteTodayChore.layer,
    ).pipe(Layer.provide(Api.layer)),
  ),
);
