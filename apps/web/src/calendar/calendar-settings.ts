import { ListCalendars, ListEventOccurrences, type CalendarReadFailed } from "#queries/calendar";
import { ListMembers } from "#queries/list-members";
import { Calendar, TimeZone } from "@fridgedoor/calendar/model";
import { Id, StoredCalendar, Version, type Member } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { SectionHeader } from "../components/section-header.ts";
import { StatusBadge, type StatusBadgeOptions } from "../components/status-badge.ts";
import { Api } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./calendar-settings.css";

const owner = Schema.NullOr(Id);

const zoneChoices = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];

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

const saveMessages = {
  changed: "This calendar changed on another device. Refresh to review the latest details.",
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
  args: { value: Calendar, ownerId: owner, version: Schema.NullOr(Version) },
  success: Message,
  invalidates: calendarQueries,
}) {
  static readonly layer = this.toLayer(
    Effect.map(Api, (api) => ({ value, ownerId, version }) => {
      const params = { calendarId: value.id };
      const payload = { source: "local", value, ownerId } as const;

      const save =
        version === null
          ? api.calendars.create({ payload })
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

const AddCalendar = Html.ref("AddCalendar", "button");

const CalendarName = Html.ref("CalendarName", "input");

const CalendarOwner = Html.ref("CalendarOwner", "select");

const changeOwnerButton = (id: string) => Html.ref(`ChangeOwner:${id}`, "button");

const sources = {
  ics: "ICS subscription",
  google: "Google Calendar",
  caldav: "CalDAV",
};

function syncStatus(sync: typeof StoredCalendar.Type.sync): StatusBadgeOptions {
  if (sync === undefined) return { label: "Sync status unavailable" };

  if (!sync.enabled) return { label: "Sync paused" };

  if (sync.lastError !== null) return { label: "Sync needs attention", tone: "warning" };

  if (sync.lastSyncAt === null) return { label: "Waiting for first sync" };

  return { label: "Synced", tone: "positive" };
}

type CalendarList = AsyncResult.AsyncResult<
  ReadonlyArray<typeof StoredCalendar.Type>,
  CalendarReadFailed
>;

function localCalendar(calendars: CalendarList, id: string) {
  return AsyncResult.isSuccess(calendars)
    ? calendars.value.find((calendar) => calendar.value.id === id && calendar.source === "local")
    : undefined;
}

function editorTrigger(draft: typeof Draft.Type | null, calendars: CalendarList) {
  return Draft.guards.ChangeOwner(draft) && localCalendar(calendars, draft.id)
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
  props: Schema.Struct({ live: Schema.Boolean }),
  model: Schema.Struct({
    live: Schema.Boolean,
    deviceTimeZone: TimeZone,
    draft: Schema.NullOr(Draft),
    busy: Schema.Boolean,
    issue: Schema.NullOr(CalendarSaveIssue),
    feedback: Schema.NullOr(Schema.String),
  }),
  restore: false,
  message: Message,
  queries: {
    calendars: { query: ListCalendars, args: () => ({}) },
    members: { query: ListMembers, args: () => ({}) },
  },
}).make({
  init: ({ props }) => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return {
      live: props.live,
      deviceTimeZone: isTimeZone(timeZone) ? timeZone : "UTC",
      draft: null,
      busy: false,
      issue: null,
      feedback: null,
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
    ClickedAddCalendar: ($, { id }) =>
      $.evolve({
        draft: Draft.Create({
          id,
          name: "",
          colour: "#27634c",
          timeZone: $.model.deviceTimeZone,
          ownerId: null,
        }),
        issue: null,
        feedback: null,
      }).run(HtmlCommand.focus(CalendarName, () => Component.noop)),
    ClickedChangeOwner: ($, { id }) => {
      const current = localCalendar($.queries.calendars, id);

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

      const current = localCalendar(result, draft.id);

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
          SaveCalendar.make({ value, ownerId: draft.ownerId, version: null }).pipe(
            Command.afterRefetch("5 seconds"),
          ),
        );
      }

      const current = localCalendar($.queries.calendars, draft.id);

      if (current?.version !== draft.version || current.ownerId === draft.ownerId) return $.model;

      return $.evolve({ busy: true, issue: null, feedback: null }).run(
        SaveCalendar.make({
          value: current.value,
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
  view: (h, { draft, busy, issue, feedback, deviceTimeZone }) => {
    const calendars = h.queries.calendars;
    const membersResult = h.queries.members;
    const members = AsyncResult.getOrElse(membersResult, () => []);
    const editing = Draft.guards.ChangeOwner(draft);

    const current = editing ? localCalendar(calendars, draft.id) : undefined;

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
      alert = `This calendar changed on another device. Current owner: ${ownerName(current.ownerId, members)}. Review this version to keep your selection and save it.`;
    }

    if (unavailable)
      alert = "This local calendar is no longer available. Your selection is still here.";

    const zones = zoneChoices.includes(deviceTimeZone)
      ? zoneChoices
      : [deviceTimeZone, ...zoneChoices];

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
            .disabled(draft !== null)
            .on("click", () => Message.ClickedAddCalendar({ id: SecureRandom.uuidV4Unsafe() }))
            .children("Add calendar"),
        }),
        h.p.attr("role", "status").children(draft === null ? feedback : null),
        AsyncResult.match(calendars, {
          onInitial: () => h.p.attr("role", "status").children("Loading calendars…"),
          onFailure: () => h.p.attr("role", "alert").children("Couldn’t load calendars."),
          onSuccess: ({ value }) =>
            value.length === 0
              ? h.p("Your household has no calendars yet.")
              : h.ul.class("calendar-settings-list").children(
                  value.map((calendar) =>
                    h.li.key(calendar.value.id).children(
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
                          h.strong(calendar.value.name || "Untitled calendar"),
                        ),
                        h.p(`${calendar.value.timeZone} · ${ownerName(calendar.ownerId, members)}`),
                        calendar.source === "local"
                          ? null
                          : h.div
                              .class("calendar-settings-status")
                              .children(
                                StatusBadge(h, { label: sources[calendar.source] }),
                                StatusBadge(h, { label: "Read only" }),
                                StatusBadge(h, syncStatus(calendar.sync)),
                              ),
                      ),
                      calendar.source === "local" &&
                        h.button
                          .class("editor-button")
                          .attrs({
                            type: "button",
                            "aria-label": `Change owner for ${calendar.value.name || "Untitled calendar"}`,
                          })
                          .ref(changeOwnerButton(calendar.value.id))
                          .disabled(draft !== null)
                          .on("click", Message.ClickedChangeOwner({ id: calendar.value.id }))
                          .children("Change owner"),
                    ),
                  ),
                ),
        }),
        (AsyncResult.isFailure(calendars) ||
          failedMembers ||
          (issue === "changed" && !newer && !unavailable)) &&
          h.button
            .class("editor-button")
            .attr("type", "button")
            .disabled(busy || calendars.waiting || membersResult.waiting)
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
                    .disabled(calendars.waiting)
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
      SaveCalendar.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(Api.layer)),
  ),
);
