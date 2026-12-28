import {
  DepartureDrafts,
  beforeClosing,
  cleanDeparture,
  departureMessages,
  departureQuestion,
  hasDepartureDraft,
} from "./departure-drafts.ts";
import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { ZoneReview } from "#domain/zone-review";
import { Agenda, agendaDetailTriggerId, AgendaEvents } from "#components/agenda";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "#components/calendar-details";
import { ListEventOccurrences } from "#queries/calendar";
import { UtcDateTime, Occurrence } from "@fridgedoor/calendar/model";
import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Id } from "@fridgedoor/domain/shared";
import { Member } from "@fridgedoor/domain/members";
import { Equal, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  CalendarDate,
  calendarDateLabel,
  calendarDayRange,
  occurrencesOnDay,
} from "#domain/day-range";
import { calendarFailure, calendarStatus } from "./calendar-status.ts";
import { OpenEventEditor } from "./event-draft.ts";
import { EditLocalEventAction } from "./event-editor.ts";
import { eventPreparationEditor } from "./event-preparation-editor.ts";
import { eventTravelEditor } from "./event-travel-editor.ts";
import {
  isFinalOccurrenceFailure,
  occurrenceDetailsStatus,
  scheduleStatus,
  settledOccurrences,
} from "./occurrence-details.ts";
import { PeopleSchedule, peopleDetailTriggerId } from "./people-view.ts";
import { ChoreItem } from "./chore-list.ts";

const { day } = AgendaEvents.cases.PressedDay.fields;

const { calendarId, occurrenceId } = AgendaEvents.cases.PressedOccurrence.fields;

const eventFields = { day, calendarId, occurrenceId };

const Selection = UiSchema.TaggedEnum({
  Day: { day, openerZone: Schema.String },
  Event: {
    ...eventFields,
    openerZone: Schema.String,
    snapshot: Occurrence,
    timeZone: Schema.String,
  },
});

const DayAgendaEvents = UiSchema.TaggedEnum({
  ClickedEditEvent: OpenEventEditor.fields,
  ClickedChore: { identity: Schema.String },
  ClickedRetry: {},
});

const AgendaMessage = UiSchema.TaggedEnum({
  PressedDay: { day },
  PressedOccurrence: eventFields,
  ReconciledDetails: {},
  ClickedEditEvent: OpenEventEditor.fields,
  ...departureMessages,
  ClickedRetry: {},
  ClickedChore: { identity: Schema.String },
});

const matchesEvent = (
  occurrence: Occurrence,
  selected: Pick<typeof Selection.cases.Event.Type, "calendarId" | "occurrenceId">,
) => occurrence.event.calendarId === selected.calendarId && occurrence.id === selected.occurrenceId;

const DayAgendaProps = Schema.Struct({
  view: Schema.Literals(["agenda", "people"]),
  chores: Schema.optional(Schema.Array(ChoreItem)),
  editorOpen: Schema.optional(Schema.Boolean),
  zoneReview: Schema.optional(ZoneReview),
  date: CalendarDate,
  now: UtcDateTime,
  timeZone: Schema.String,
  locale: Schema.String,
  member: Schema.optional(Id),
  members: Schema.Array(Member),
  calendars: Schema.Array(StoredCalendar),
});

/** Use the same visible rows to render the agenda and decide whether details can stay open. */
function visibleDay(
  { date, timeZone, member, members, calendars }: typeof DayAgendaProps.Type,
  results: ReadonlyArray<Occurrence>,
) {
  const range = calendarDayRange(Temporal.PlainDate.from(date), timeZone);
  const membersById = new Map(members.map((member) => [member.id, member]));

  const visibleCalendars = calendars.filter(({ ownerId }) =>
    member === undefined ? ownerId === null || membersById.has(ownerId) : ownerId === member,
  );

  const calendarsById = new Map(visibleCalendars.map((calendar) => [calendar.value.id, calendar]));

  const occurrences = occurrencesOnDay(results, range).filter(({ event }) =>
    calendarsById.has(event.calendarId),
  );

  return { range, membersById, visibleCalendars, calendarsById, occurrences };
}

function reconciledAgendaDetails(
  selection: typeof Selection.Type | null,
  props: typeof DayAgendaProps.Type,
  result: Parameters<typeof settledOccurrences>[0],
) {
  if (selection === null || isFinalOccurrenceFailure(result)) return null;

  const { date, timeZone } = props;
  const changedZone = Selection.guards.Event(selection) && selection.timeZone !== timeZone;

  if (selection.day !== date && !changedZone) return null;

  const settled = settledOccurrences(result);
  const { calendarsById, occurrences } = visibleDay(props, settled ?? []);

  if (Selection.guards.Event(selection) && !calendarsById.has(selection.calendarId)) return null;

  if (settled === undefined) return selection;

  if (Selection.guards.Day(selection)) return occurrences.length === 0 ? null : selection;

  const snapshot = occurrences.find((item) => matchesEvent(item, selection));

  return snapshot === undefined
    ? null
    : Selection.Event({ ...selection, day: date, snapshot, timeZone });
}

export function CalendarFeedback<M>(h: Html.H<M>, error: string | null, onRetry: M) {
  return error === null
    ? calendarStatus(h, "Loading calendar…")
    : calendarFailure(h, error, onRetry);
}

/** Scope Agenda and People details and occurrence results to the active date and member. */
export const DayAgenda = Html.component({
  name: "DayAgenda",
  props: DayAgendaProps,
  model: Schema.Struct({
    departure: DepartureDrafts,
    selection: Schema.NullOr(Selection),
    returnToAgenda: Schema.Boolean,
  }),
  message: AgendaMessage,
  events: DayAgendaEvents,
  restore: false,
  queries: {
    occurrences: {
      query: ListEventOccurrences,
      args: ({ props: { date, timeZone, member } }) => {
        const { query } = calendarDayRange(Temporal.PlainDate.from(date), timeZone);

        return member === undefined ? query : { ...query, members: [member] };
      },
      restore: false,
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({ departure: cleanDeparture, selection: null, returnToAgenda: false }),
  update: {
    PressedDay: ($, event) =>
      $.evolve({
        departure: cleanDeparture,
        selection: Selection.Day({ ...event, openerZone: $.props.timeZone }),
        returnToAgenda: false,
      }),
    PressedOccurrence: ($, event) => {
      const snapshot = AsyncResult.getOrElse($.queries.occurrences, () => []).find((item) =>
        matchesEvent(item, event),
      );

      return snapshot === undefined
        ? $.model
        : $.evolve({
            departure: cleanDeparture,
            selection: Selection.Event({
              ...event,
              openerZone: $.props.timeZone,
              snapshot,
              timeZone: $.props.timeZone,
            }),
            returnToAgenda: false,
          });
    },
    ReconciledDetails: ($) => {
      const selection = reconciledAgendaDetails($.model.selection, $.props, $.queries.occurrences);

      return Equal.equals(selection, $.model.selection)
        ? $.model
        : $.evolve({ selection, returnToAgenda: selection === null });
    },
    ChangedDeparture: ($, { editor, state }) =>
      $.evolve({ departure: { ...$.model.departure, [editor]: state } }),
    KeptDeparture: ($) => $.evolve({ departure: { ...$.model.departure, asking: false } }),
    ClosedDetails: ($, { discard }) => {
      const departure = beforeClosing($.model.departure, discard);

      if (departure !== null) return $.evolve({ departure });

      return $.evolve({
        departure: cleanDeparture,
        selection: null,
        returnToAgenda:
          $.model.selection !== null && $.model.selection.openerZone !== $.props.timeZone,
      });
    },
    ClickedEditEvent: ($, target) =>
      $.evolve({ selection: hasDepartureDraft($.model.departure) ? $.model.selection : null }).emit(
        DayAgendaEvents.ClickedEditEvent(target),
      ),
    ClickedRetry: ($) => $.emit(DayAgendaEvents.ClickedRetry()),
    ClickedChore: ($, { identity }) => $.emit(DayAgendaEvents.ClickedChore({ identity })),
  },
  subscriptions: ({ model, props, queries: { occurrences: result } }) => {
    const selection = reconciledAgendaDetails(model.selection, props, result);

    return Equal.equals(selection, model.selection)
      ? []
      : [Subscription.make("agenda-details", Stream.succeed(AgendaMessage.ReconciledDetails()))];
  },
  view: (h, { departure, selection: storedSelection, returnToAgenda }) => {
    const { date, now, timeZone, locale, members, member, view } = h.props;
    const result = h.queries.occurrences;

    const { range, membersById, visibleCalendars, calendarsById, occurrences } = visibleDay(
      h.props,
      shownReadValue(result) ?? [],
    );

    const occurrencesRead = presentRead(result);
    const selection = reconciledAgendaDetails(storedSelection, h.props, result);
    const selected = selection?._tag === "Event" ? selection : undefined;
    const occurrence = selected?.snapshot;
    const pending = selected !== undefined && selected.timeZone !== timeZone;

    const calendar = occurrence && calendarsById.get(occurrence.event.calendarId);
    const ownerId = calendar?.ownerId;
    const owner = ownerId == null ? ownerId : membersById.get(ownerId);
    const suspended = pending || h.props.editorOpen === true;
    const travel = eventTravelEditor(h, occurrence, suspended, AgendaMessage.ChangedDeparture);

    const preparation = eventPreparationEditor(
      h,
      occurrence,
      timeZone,
      members,
      suspended,
      h.props.zoneReview,
      AgendaMessage.ChangedDeparture,
    );

    const details = selected
      ? eventDetails(h, selected.snapshot, locale, selected.timeZone, {
          calendarName: calendar?.value.name,
          owner,
        })
      : selection?._tag === "Day"
        ? (scheduleStatus(
            h,
            calendarDateLabel(date, locale),
            result,
            AgendaMessage.ClickedRetry(),
          ) ?? dayDetails(h, calendarDateLabel(date, locale), occurrences))
        : null;

    const detailTriggerId = (event: AgendaEvents) => agendaDetailTriggerId(h, event);

    const triggerId =
      selection === null
        ? undefined
        : Selection.match(selection, {
            Day: () => detailTriggerId(AgendaEvents.PressedDay({ day: date })),
            Event: (event) =>
              view === "people"
                ? peopleDetailTriggerId(h, event)
                : detailTriggerId(AgendaEvents.PressedOccurrence(event)),
          });

    const restoreFocus = returnToAgenda || (storedSelection !== null && selection === null);

    const root = h.div.attrs({
      role: "region",
      "aria-label": view === "people" ? "Calendar people" : "Calendar agenda",
      tabindex: "-1",
      "data-final-focus": restoreFocus ? calendarDetailsId(h) : undefined,
    });

    return root.children(
      reportReadOutage(h, [result]),
      !("value" in occurrencesRead) &&
        CalendarFeedback(
          h,
          AsyncResult.isFailure(result) ? "Couldn’t load events for this date." : null,
          AgendaMessage.ClickedRetry(),
        ),
      view === "people" && ("value" in occurrencesRead || h.props.chores !== undefined)
        ? PeopleSchedule(h, {
            date,
            range: range.dates,
            timeZone,
            locale,
            members,
            calendars: visibleCalendars,
            occurrences,
            hasEventsRead: "value" in occurrencesRead,
            member,
            popupId: calendarDetailsId(h),
            openTriggerId: triggerId,
            onPress: AgendaMessage.PressedOccurrence,
            chores:
              h.props.chores === undefined
                ? undefined
                : { items: h.props.chores, onChore: AgendaMessage.ClickedChore },
          })
        : "value" in occurrencesRead &&
            Agenda(h, {
              timetable: true,
              props: {
                occurrences,
                calendars: visibleCalendars,
                members,
                range: range.dates,
                now,
                zone: timeZone,
                locale,
                ...(!pending && selected && { selectedOccurrence: selected }),
                ...(selection?._tag === "Day" && { selectedDay: date }),
              },
              onEmit: {
                PressedDay: AgendaMessage.PressedDay,
                PressedOccurrence: AgendaMessage.PressedOccurrence,
              },
              detailTriggerId,
              detailsPopup: { id: calendarDetailsId(h), triggerId },
            }),
      CalendarDetails(h, details, AgendaMessage.ClosedDetails({}), {
        triggerId,
        content: [
          occurrence && pending && occurrenceDetailsStatus(h, result, AgendaMessage.ClickedRetry()),
          travel,
          preparation,
        ],
        discard: departureQuestion(
          departure,
          AgendaMessage.KeptDeparture(),
          AgendaMessage.ClosedDetails({ discard: true }),
        ),
        edit:
          !pending &&
          occurrence &&
          (calendar?.source === "local" || calendar?.googleWrites) &&
          triggerId !== undefined &&
          EditLocalEventAction(h, {
            props: { occurrence, calendar, timeZone, triggerId },
            onEmit: { ClickedEditEvent: AgendaMessage.ClickedEditEvent },
          }),
        keepOpenOnOutsidePress: travel !== undefined,
      }),
    );
  },
});
