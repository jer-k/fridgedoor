import { KeepPanelFocus } from "#components/keep-panel-focus";
import { readWaiting } from "#queries/retry-failed-read";
import { SetupProgress } from "../household/setup-progress.ts";
import { ListCalendars, ListEventOccurrences, type CalendarReadFailed } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { Calendar, TimeZone } from "@fridgedoor/calendar/model";
import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Id, Version } from "@fridgedoor/domain/shared";
import { type Member } from "@fridgedoor/domain/members";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { SectionHeader } from "../components/section-header.ts";
import { StatusBadge, type StatusBadgeOptions } from "../components/status-badge.ts";
import { CalendarApi, MembersApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import { calendarTimeZones } from "./calendar-time-zones.ts";
import { GoogleWriteSettings } from "./google-write-settings.ts";
import { IcsFeedSetup } from "./ics-feed-setup.ts";
import "./calendar-settings.css";

const owner = Schema.NullOr(Id);

const isTimeZone = Schema.is(TimeZone);

const isColour = Schema.is(Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i)));

const Draft = UiSchema.TaggedEnum({
  Create: {
    id: Id,
    name: Schema.String,
    colour: Schema.String,
    timeZone: Schema.String,
    ownerId: owner,
  },
  ChangeOwner: { id: Id, name: Schema.String, version: Version, ownerId: owner },
});

const CalendarSaveIssue = Schema.Literals([
  "changed",
  "created",
  "owner",
  "invalid",
  "unconfirmed",
]);

const IcsRefreshOutcome = Schema.Literals(["synced", "feed", "unavailable", "unconfirmed"]);

const refreshMessages = {
  refreshing: "Refreshing subscription…",
  synced: "Refresh complete.",
  feed: "Couldn’t refresh the feed. Saved events are still available. Try refreshing again.",
  unavailable: "This subscription is no longer available.",
  unconfirmed: "Couldn’t confirm the refresh. Try again when connected.",
} satisfies Record<typeof IcsRefreshOutcome.Type | "refreshing", string>;

const saveMessages = {
  changed: "This calendar changed while you were editing. Refresh to review the latest details.",
  created:
    "A calendar already exists for this draft. Check the calendar list or start another calendar with these details.",
  owner: "The selected owner is unavailable. Choose a household member or No owner.",
  invalid:
    "The server rejected these calendar details. Check the name, time zone and owner before trying again.",
  unconfirmed: "Couldn’t confirm the save. Your changes are still here. Try again when connected.",
} satisfies Record<typeof CalendarSaveIssue.Type, string>;

/** Calendar Settings interactions and the safe outcomes of a calendar write. */
export const CalendarSettingsMessage = UiSchema.TaggedEnum({
  ClickedAddCalendar: { id: Id },
  ClickedChangeOwner: { id: Id },
  UpdatedCalendarField: {
    field: Schema.Literals(["name", "colour", "timeZone"]),
    value: Schema.String,
  },
  SelectedOwner: { ownerId: owner },
  SubmittedCalendar: {},
  ClickedCancel: {},
  ClickedRefreshCalendars: {},
  ClickedRefreshSubscription: { id: Id },
  FinishedRefreshSubscription: { id: Id, outcome: IcsRefreshOutcome },
  ReceivedHouseholdChange: {},
  ReviewedCalendarVersion: { version: Version },
  ClickedStartAnotherCalendar: { id: Id },
  SucceededSaveCalendar: {},
  FailedSaveCalendar: { issue: CalendarSaveIssue },
});

const Message = CalendarSettingsMessage;

const calendarQueries = () => [ListCalendars, ListEventOccurrences, ListMembers];

/** Refetches calendar metadata, filtered occurrences and the household owner choices. */
export class RefreshCalendars extends Command.Service<RefreshCalendars>()(
  "calendar/RefreshCalendars",
  { args: {}, invalidates: calendarQueries },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

/** Saves local metadata with the reviewed version, or creates with a draft ID that survives retries. */
export class SaveCalendar extends Command.Service<SaveCalendar>()("calendar/SaveCalendar", {
  args: {
    value: Calendar,
    source: Schema.Literals(["local", "ics"]),
    ownerId: owner,
    version: Schema.NullOr(Version),
  },
  success: Message,
  invalidates: calendarQueries,
}) {
  static readonly layer = this.toLayer(
    Effect.map(CalendarApi, (api) => ({ value, source, ownerId, version }) => {
      const params = { calendarId: value.id };
      const payload = { source, value, ownerId };

      const save =
        version === null
          ? api.calendars.create({ payload: { ...payload, source: "local" } })
          : api.calendars.update({ params, payload: { ...payload, version } });

      return save.pipe(
        Effect.matchEffect({
          onSuccess: () => Effect.succeed(Message.SucceededSaveCalendar()),
          onFailure: (error) => {
            if (Predicate.isTagged("Conflict")(error)) {
              if (version !== null)
                return Effect.succeed(Message.FailedSaveCalendar({ issue: "changed" }));

              return api.calendars.get({ params }).pipe(
                Effect.match({
                  onSuccess: (current) =>
                    current.source === "local" &&
                    current.ownerId === ownerId &&
                    current.value.name === value.name &&
                    current.value.colour === value.colour &&
                    current.value.timeZone === value.timeZone
                      ? Message.SucceededSaveCalendar()
                      : Message.FailedSaveCalendar({ issue: "created" }),
                  onFailure: () => Message.FailedSaveCalendar({ issue: "unconfirmed" }),
                }),
              );
            }

            if (Predicate.isTagged("InvalidCalendarRequest")(error))
              return Effect.succeed(Message.FailedSaveCalendar({ issue: "invalid" }));

            if (Predicate.isTagged("NotFound")(error)) {
              const missingOwner =
                error.id === ownerId && (version === null || error.id !== value.id);

              if (missingOwner)
                return Effect.succeed(Message.FailedSaveCalendar({ issue: "owner" }));

              if (version !== null)
                return Effect.succeed(Message.FailedSaveCalendar({ issue: "changed" }));
            }

            return Effect.succeed(Message.FailedSaveCalendar({ issue: "unconfirmed" }));
          },
        }),
      );
    }),
  );
}

/** Refreshes the existing server-side feed and reports only a safe outcome. */
export class RefreshIcsSubscription extends Command.Service<RefreshIcsSubscription>()(
  "calendar/RefreshIcsSubscription",
  {
    args: { id: Id },
    success: Message,
    invalidates: () => [ListCalendars, ListEventOccurrences],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) =>
        ({ id }) =>
          api.calendars.refresh({ params: { calendarId: id } }).pipe(
            Effect.match({
              onSuccess: () => Message.FinishedRefreshSubscription({ id, outcome: "synced" }),
              onFailure: (error) =>
                Message.FinishedRefreshSubscription({
                  id,
                  outcome: Predicate.isTagged("SubscriptionFeedError")(error)
                    ? "feed"
                    : Predicate.isTagged("NotFound")(error) ||
                        Predicate.isTagged("InvalidCalendarRequest")(error)
                      ? "unavailable"
                      : "unconfirmed",
                }),
            }),
          ),
    ),
  );
}

const AddCalendar = Html.ref("AddCalendar", "button");

const CalendarName = Html.ref("CalendarName", "input");

const CalendarOwner = Html.ref("CalendarOwner", "select");

const changeOwnerButton = (id: string) => Html.ref(`ChangeOwner:${id}`, "button");

const sources = {
  ics: "ICS subscription",
  google: "Google Calendar",
  caldav: "CalDAV",
};

const syncWarning = { label: "Sync needs attention", tone: "warning" } as const;

function syncStatus(
  sync: typeof StoredCalendar.Type.sync,
  refreshFailed: boolean,
): StatusBadgeOptions {
  if (sync?.enabled === false) return { label: "Sync paused" };

  if (refreshFailed || sync?.lastError != null) return syncWarning;

  if (sync === undefined) return { label: "Sync status unavailable" };

  if (sync.lastSyncAt === null) return { label: "Waiting for first sync" };

  return { label: "Synced", tone: "positive" };
}

type CalendarList = AsyncResult.AsyncResult<
  ReadonlyArray<typeof StoredCalendar.Type>,
  CalendarReadFailed
>;

function canChangeOwner(
  calendar: typeof StoredCalendar.Type,
): calendar is typeof StoredCalendar.Type & { readonly source: "local" | "ics" } {
  return calendar.source === "local" || calendar.source === "ics";
}

function findCalendar(calendars: CalendarList, id: string) {
  return AsyncResult.isSuccess(calendars)
    ? calendars.value.find((calendar) => calendar.value.id === id)
    : undefined;
}

function ownableCalendar(calendars: CalendarList, id: string) {
  const current = findCalendar(calendars, id);

  return current !== undefined && canChangeOwner(current) ? current : undefined;
}

function editorTrigger(draft: typeof Draft.Type | null, calendars: CalendarList) {
  return Draft.guards.ChangeOwner(draft) && ownableCalendar(calendars, draft.id)
    ? changeOwnerButton(draft.id)
    : AddCalendar;
}

function ownerName(ownerId: string | null, members: ReadonlyArray<typeof Member.Type>) {
  return ownerId === null
    ? "No owner"
    : (members.find(({ id }) => id === ownerId)?.name ?? "Owner unavailable");
}

/** Calendar management with explicit review before applying an owner draft to a newer revision. */
export const CalendarSettingsNoDeps = Html.component({
  name: "CalendarSettings",
  props: Schema.Struct({ live: Schema.Boolean, timeZone: Schema.NullOr(TimeZone) }),
  model: Schema.Struct({
    live: Schema.Boolean,
    draft: Schema.NullOr(Draft),
    busy: Schema.Boolean,
    issue: Schema.NullOr(CalendarSaveIssue),
    feedback: Schema.NullOr(Schema.String),
    refresh: Schema.NullOr(
      Schema.Struct({
        id: Id,
        outcome: Schema.Union([IcsRefreshOutcome, Schema.Literal("refreshing")]),
        previousSyncAt: Schema.NullOr(Schema.String),
      }),
    ),
  }),
  restore: false,
  reads: {
    setup: {
      owner: SetupProgress,
      optional: true,
      report: ({ draft }) => (draft === null ? null : "calendars"),
    },
  },
  message: Message,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
  },
}).make({
  init: ({ props }) => {
    return {
      live: props.live,
      draft: null,
      busy: false,
      issue: null,
      feedback: null,
      refresh: null,
    };
  },
  subscriptions: ({ model }) => [
    model.live &&
      Subscription.make(
        "changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
      ),
  ],
  update: {
    ReceivedHouseholdChange: ($) => $.run(RefreshCalendars.make({})),
    ClickedRefreshCalendars: ($) => $.run(RefreshCalendars.make({})),
    ClickedRefreshSubscription: ($, { id }) => {
      const calendar = findCalendar($.queries.calendars, id);

      if ($.model.refresh?.outcome === "refreshing" || calendar?.source !== "ics") return $.model;

      return $.evolve({
        refresh: { id, outcome: "refreshing", previousSyncAt: calendar.sync?.lastSyncAt ?? null },
      }).run(RefreshIcsSubscription.make({ id }).pipe(Command.afterRefetch("5 seconds")));
    },
    FinishedRefreshSubscription: ($, { id, outcome }) => {
      const { refresh } = $.model;

      return refresh?.id === id && refresh.outcome === "refreshing"
        ? $.evolve({ refresh: { ...refresh, outcome } })
        : $.model;
    },
    ClickedAddCalendar: ($, { id }) =>
      $.props.timeZone === null
        ? $.model
        : $.evolve({
            draft: Draft.Create({
              id,
              name: "",
              colour: "#27634c",
              timeZone: $.props.timeZone,
              ownerId: null,
            }),
            issue: null,
            feedback: null,
          }).run(HtmlCommand.focus(CalendarName, () => Component.noop)),
    ClickedChangeOwner: ($, { id }) => {
      const current = ownableCalendar($.queries.calendars, id);

      if (current === undefined) return $.model;

      return $.evolve({
        draft: Draft.ChangeOwner({
          id,
          name: current.value.name,
          version: current.version,
          ownerId: current.ownerId,
        }),
        issue: null,
        feedback: null,
      }).run(HtmlCommand.focus(CalendarOwner, () => Component.noop));
    },
    UpdatedCalendarField: ($, { field, value }) => {
      const { draft } = $.model;

      return Draft.guards.Create(draft)
        ? $.evolve({
            draft: { ...draft, [field]: value },
            issue: $.model.issue === "invalid" ? null : $.model.issue,
          })
        : $.model;
    },
    SelectedOwner: ($, { ownerId }) => {
      const { draft, issue } = $.model;

      return draft === null
        ? $.model
        : $.evolve({
            draft: { ...draft, ownerId },
            issue: issue === "owner" || issue === "invalid" ? null : issue,
          });
    },
    ClickedCancel: ($) => {
      const ref = editorTrigger($.model.draft, $.queries.calendars);

      return $.evolve({ draft: null, issue: null, feedback: null }).run(
        HtmlCommand.focus(ref, () => Component.noop),
      );
    },
    ReviewedCalendarVersion: ($, { version }) => {
      const { draft, busy } = $.model;
      const result = $.queries.calendars;

      if (
        busy ||
        !Draft.guards.ChangeOwner(draft) ||
        !AsyncResult.isSuccess(result) ||
        result.waiting
      )
        return $.model;

      const current = ownableCalendar(result, draft.id);

      if (current?.version !== version || draft.version === version) return $.model;

      return $.evolve({
        draft: { ...draft, name: current.value.name, version },
        issue: null,
        feedback: null,
      }).run(HtmlCommand.focus(CalendarOwner, () => Component.noop));
    },
    ClickedStartAnotherCalendar: ($, { id }) => {
      const { draft, issue } = $.model;

      if (issue !== "created" || !Draft.guards.Create(draft)) return $.model;

      return $.evolve({ draft: { ...draft, id }, issue: null }).run(
        HtmlCommand.focus(CalendarName, () => Component.noop),
      );
    },
    SubmittedCalendar: ($) => {
      const { draft, busy, issue } = $.model;

      if (draft === null || busy || issue === "created" || issue === "changed" || issue === "owner")
        return $.model;

      const members = $.queries.members;

      if (
        draft.ownerId !== null &&
        (!AsyncResult.isSuccess(members) || !members.value.some(({ id }) => id === draft.ownerId))
      ) {
        return $.evolve({ issue: "owner", feedback: null });
      }

      if (Draft.guards.Create(draft)) {
        const name = draft.name.trim();

        if (name === "") return $.evolve({ feedback: "Enter a calendar name." });

        if (!isColour(draft.colour)) return $.evolve({ feedback: "Choose a calendar colour." });

        if (!isTimeZone(draft.timeZone)) return $.evolve({ feedback: "Choose a valid time zone." });

        const value = { id: draft.id, name, colour: draft.colour, timeZone: draft.timeZone };

        return $.evolve({ busy: true, issue: null, feedback: null }).run(
          SaveCalendar.make({ value, source: "local", ownerId: draft.ownerId, version: null }).pipe(
            Command.afterRefetch("5 seconds"),
          ),
        );
      }

      const current = ownableCalendar($.queries.calendars, draft.id);

      if (current?.version !== draft.version || current.ownerId === draft.ownerId) return $.model;

      const { extra: _extra, ...metadata } = current.value;

      return $.evolve({ busy: true, issue: null, feedback: null }).run(
        SaveCalendar.make({
          value: current.source === "ics" ? metadata : current.value,
          source: current.source,
          ownerId: draft.ownerId,
          version: draft.version,
        }).pipe(Command.afterRefetch("5 seconds")),
      );
    },
    SucceededSaveCalendar: ($) => {
      const { draft } = $.model;
      const ref = editorTrigger(draft, $.queries.calendars);

      return $.evolve({
        draft: null,
        busy: false,
        issue: null,
        feedback: Draft.guards.ChangeOwner(draft) ? "Calendar owner saved." : "Calendar created.",
      }).run(HtmlCommand.focus(ref, () => Component.noop));
    },
    FailedSaveCalendar: ($, { issue }) => $.evolve({ busy: false, issue, feedback: null }),
  },
  view: (h, { draft, busy, issue, feedback, refresh }) => {
    const calendars = h.queries.calendars;
    const membersResult = h.queries.members;
    const members = AsyncResult.getOrElse(membersResult, () => []);
    const editing = Draft.guards.ChangeOwner(draft);

    const current = editing ? ownableCalendar(calendars, draft.id) : undefined;

    const unavailable =
      editing && AsyncResult.isSuccess(calendars) && !calendars.waiting && current === undefined;

    const newer = editing && current !== undefined && current.version !== draft.version;
    const alreadyAssigned = newer && current.ownerId === draft.ownerId;
    const missingOwner = draft?.ownerId != null && !members.some(({ id }) => id === draft.ownerId);
    const loadingMembers = AsyncResult.isInitial(membersResult);
    const failedMembers = AsyncResult.isFailure(membersResult);

    const unableToSave =
      busy ||
      issue === "created" ||
      issue === "changed" ||
      issue === "owner" ||
      (editing && (current === undefined || newer || current.ownerId === draft.ownerId)) ||
      (draft?.ownerId != null && (missingOwner || loadingMembers || failedMembers));

    const draftIssue =
      issue ?? (missingOwner && AsyncResult.isSuccess(membersResult) ? "owner" : null);

    let alert = draftIssue === null ? feedback : saveMessages[draftIssue];

    if (alreadyAssigned) {
      alert =
        "This calendar already has your selected owner. Close the form or choose another owner.";
    } else if (newer) {
      alert = `This calendar changed while you were editing. Current owner: ${ownerName(current.ownerId, members)}. Review this version to keep your selection and save it.`;
    }

    if (unavailable) alert = "This calendar is no longer available. Your selection is still here.";

    const zones = calendarTimeZones(
      Draft.guards.Create(draft) ? draft.timeZone : (h.props.timeZone ?? "UTC"),
    );

    const syncDateFormat =
      h.props.timeZone === null
        ? null
        : new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: h.props.timeZone,
          });

    return h.section
      .class("settings-panel calendar-settings")
      .attr("aria-labelledby", "calendar-settings-heading")
      .children(
        SectionHeader(h, {
          title: "Calendars",
          level: 2,
          headingId: "calendar-settings-heading",
          action: h.button
            .class("editor-button editor-primary")
            .attr("type", "button")
            .ref(AddCalendar)
            .disabled(draft !== null || h.props.timeZone === null)
            .on("click", () => Message.ClickedAddCalendar({ id: SecureRandom.uuidV4Unsafe() }))
            .children("Add calendar"),
        }),
        h.p.attr("role", "status").children(draft === null ? feedback : null),
        refresh !== null &&
          findCalendar(calendars, refresh.id)?.source !== "ics" &&
          h.p.attr("role", "status").children(refreshMessages[refresh.outcome]),
        AsyncResult.match(calendars, {
          onInitial: () => h.p.attr("role", "status").children("Loading calendars…"),
          onFailure: () => h.p.attr("role", "alert").children("Couldn’t load calendars."),
          onSuccess: ({ value }) =>
            value.length === 0
              ? h.p("Your household has no calendars yet.")
              : h.ul.class("calendar-settings-list").children(
                  value.map((calendar) => {
                    const { id, name, timeZone } = calendar.value;
                    const label = name || "Untitled calendar";
                    const accessId = h.id("google-access-" + id);
                    const isIcs = calendar.source === "ics";
                    const lastSynced = Date.parse(calendar.sync?.lastSyncAt ?? "");
                    const attempt = refresh?.id === id ? refresh : null;

                    const syncedAfterAttempt =
                      Number.isFinite(lastSynced) &&
                      (attempt?.previousSyncAt == null ||
                        lastSynced > Date.parse(attempt.previousSyncAt));

                    const refreshFailed = attempt?.outcome === "feed" && !syncedAfterAttempt;

                    const refreshFeedback =
                      attempt === null || (attempt.outcome === "feed" && !refreshFailed)
                        ? null
                        : refreshMessages[attempt.outcome];

                    return h.li.key(id).children(
                      h.div.class("calendar-settings-details").children(
                        h.div.class("calendar-settings-name").children(
                          h.span
                            .class("member-colour")
                            .attr("aria-hidden", "true")
                            .style({
                              backgroundColor: /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/iu.test(
                                calendar.value.colour,
                              )
                                ? calendar.value.colour
                                : "var(--fd-orchard-accent)",
                            }),
                          h.strong(label),
                        ),
                        h.p(`${timeZone} · ${ownerName(calendar.ownerId, members)}`),
                        calendar.source === "local"
                          ? null
                          : h.div.class("calendar-settings-status").children(
                              StatusBadge(h, { label: sources[calendar.source] }),
                              StatusBadge(h, {
                                label: calendar.googleWrites
                                  ? "Google writes on"
                                  : isIcs
                                    ? "Read-only events"
                                    : "Read only",
                              }),
                              StatusBadge(h, syncStatus(calendar.sync, refreshFailed)),
                              isIcs &&
                                calendar.sync?.enabled === false &&
                                (calendar.sync.lastError !== null || refreshFailed) &&
                                StatusBadge(h, syncWarning),
                            ),
                        calendar.google &&
                          calendar.googleLinkId &&
                          calendar.googleAccountUpdatedAt &&
                          h.div
                            .onMount(
                              KeepPanelFocus({
                                controls: [calendar.googleLinkId],
                                fallbackId: accessId,
                              }),
                            )
                            .children(
                              GoogleWriteSettings(h, {
                                key: calendar.googleLinkId,
                                props: {
                                  accessId,
                                  calendarId: id,
                                  linkId: calendar.googleLinkId,
                                  accountUpdatedAt: calendar.googleAccountUpdatedAt,
                                  remoteId: calendar.google.calendarId,
                                  enabled: !!calendar.googleWrites,
                                },
                              }),
                            ),
                        isIcs && [
                          syncDateFormat !== null &&
                            Number.isFinite(lastSynced) &&
                            h.p(
                              "Last successful sync ",
                              h.time
                                .attr("datetime", new Date(lastSynced).toISOString())
                                .children(syncDateFormat.format(lastSynced)),
                            ),
                          h.p
                            .class("calendar-settings-refresh-status")
                            .attr("role", "status")
                            .children(refreshFeedback),
                        ],
                      ),
                      canChangeOwner(calendar) &&
                        h.div.class("calendar-settings-actions").children(
                          isIcs &&
                            h.button
                              .class("editor-button")
                              .attrs({
                                type: "button",
                                "aria-label": `Refresh now for ${label}`,
                                "aria-disabled":
                                  refresh?.outcome === "refreshing" ? "true" : undefined,
                              })
                              .on("click", Message.ClickedRefreshSubscription({ id }))
                              .children("Refresh now"),
                          h.button
                            .class("editor-button")
                            .attrs({ type: "button", "aria-label": `Change owner for ${label}` })
                            .ref(changeOwnerButton(id))
                            .disabled(draft !== null)
                            .on("click", Message.ClickedChangeOwner({ id }))
                            .children("Change owner"),
                        ),
                    );
                  }),
                ),
        }),
        (AsyncResult.isFailure(calendars) ||
          failedMembers ||
          (issue === "changed" && !newer && !unavailable)) &&
          h.button
            .class("editor-button")
            .attr("type", "button")
            .disabled(busy || readWaiting(calendars) || readWaiting(membersResult))
            .on("click", Message.ClickedRefreshCalendars())
            .children("Refresh calendars and owners"),
        draft === null
          ? null
          : h.form
              .class("member-form calendar-settings-form")
              .on("submit", Message.SubmittedCalendar())
              .children(
                h.h3(
                  editing
                    ? `Change owner for ${current?.value.name || draft.name || "Untitled calendar"}`
                    : "Add calendar",
                ),
                !busy &&
                  alert !== null &&
                  h.p.attr("role", "alert").class("editor-error").children(alert),
                newer &&
                  !alreadyAssigned &&
                  !busy &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .disabled(readWaiting(calendars))
                    .on("click", Message.ReviewedCalendarVersion({ version: current.version }))
                    .children("Keep my selection on this version"),
                issue === "created" &&
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .on("click", () =>
                      Message.ClickedStartAnotherCalendar({ id: SecureRandom.uuidV4Unsafe() }),
                    )
                    .children("Start another calendar"),
                h.fieldset.disabled(busy).children(
                  !editing && [
                    h.label.class("editor-field").children(
                      "Calendar name",
                      h.input
                        .ref(CalendarName)
                        .attr("aria-required", "true")
                        .value(draft.name)
                        .on("input", ({ value }) =>
                          Message.UpdatedCalendarField({ field: "name", value }),
                        ),
                    ),
                    h.label.class("editor-field").children(
                      "Colour",
                      h.input
                        .attr("type", "color")
                        .value(draft.colour)
                        .on("input", ({ value }) =>
                          Message.UpdatedCalendarField({ field: "colour", value }),
                        ),
                    ),
                    h.label.class("editor-field").children(
                      "Time zone",
                      h.select
                        .value(draft.timeZone)
                        .on("change", ({ value }) =>
                          Message.UpdatedCalendarField({ field: "timeZone", value }),
                        )
                        .children(
                          zones.map((zone) =>
                            h.option.key(zone).attr("value", zone).children(zone),
                          ),
                        ),
                    ),
                  ],
                  h.label.class("editor-field").children(
                    "Owner",
                    h.select
                      .ref(CalendarOwner)
                      .value(draft.ownerId ?? "")
                      .on("change", ({ value }) =>
                        Message.SelectedOwner({ ownerId: value || null }),
                      )
                      .children(
                        h.option.key("").attr("value", "").children("No owner"),
                        missingOwner &&
                          h.option
                            .key(draft.ownerId ?? "")
                            .attr("value", draft.ownerId ?? "")
                            .children("Unavailable member"),
                        members.map(({ id, name }) =>
                          h.option.key(id).attr("value", id).children(name),
                        ),
                      ),
                  ),
                  loadingMembers &&
                    h.p.attr("role", "status").children("Loading household members…"),
                  failedMembers &&
                    h.p
                      .attr("role", "alert")
                      .children(
                        "Couldn’t load household members. Refresh the list or choose No owner.",
                      ),
                ),
                h.div.class("editor-actions").children(
                  h.button
                    .class("editor-button")
                    .attr("type", "button")
                    .disabled(busy)
                    .on("click", Message.ClickedCancel())
                    .children(alreadyAssigned ? "Close" : "Cancel"),
                  h.button
                    .class("editor-button editor-primary")
                    .attr("type", "submit")
                    .disabled(!busy && unableToSave)
                    .attr("aria-disabled", busy ? "true" : undefined)
                    .children(busy ? "Saving…" : editing ? "Save owner" : "Create calendar"),
                ),
              ),
        IcsFeedSetup(h, { props: { defaultTimeZone: h.props.timeZone } }),
      );
  },
});

/** Calendar panel and its live queries and commands for Settings. */
export const CalendarSettings = CalendarSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListCalendars.layer,
      ListMembers.layer,
      RefreshCalendars.layer,
      RefreshIcsSubscription.layer,
      SaveCalendar.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide([CalendarApi.layer, MembersApi.layer])),
  ),
);
