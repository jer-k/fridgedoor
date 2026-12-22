import { KeepPanelFocus } from "#components/keep-panel-focus";
import { AdminAccess, AdminHousehold } from "@fridgedoor/domain/admin";
import { Effect, Layer, Predicate, Schema } from "effect";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { CalendarSettings } from "../calendar/calendar-settings.ts";
import { SetupSummary } from "../household/setup-summary.ts";
import { SetupProgress, SetupStep } from "../household/setup-progress.ts";
import { HouseholdSettings } from "../household/household-settings.ts";
import { HouseholdTimeZoneSettings } from "../household/household-time-zone-settings.ts";
import { HouseholdTimeZoneState } from "../household/household-time-zone-scope.ts";
import { NamedDisplays } from "../household/named-displays.ts";
import { AdminApi } from "../services/api.ts";
import "./settings.css";

const saveButton = Html.ref("SaveHouseholdName", "button");

const focusSave = HtmlCommand.focus(saveButton, () => Component.noop);

const guideHeading = Html.ref("SetupHeading", "h2");

const guideButton = Html.ref("SetupButton", "button");

const Guide = Schema.Union([SetupStep, Schema.Literal("overview")]);

const guideSteps = {
  name: { title: "1 of 4 · Name your household", next: "zone", action: "Next: Time zone" },
  zone: { title: "2 of 4 · Set the time zone", next: "members", action: "Next: Family members" },
  members: { title: "3 of 4 · Add family members", next: "calendars", action: "Next: Calendars" },
  calendars: { title: "4 of 4 · Connect calendars", next: "overview", action: "Review setup" },
} satisfies Record<
  typeof SetupStep.Type,
  { title: string; next: typeof Guide.Type; action: string }
>;

const Message = UiSchema.TaggedEnum({
  RequestedAccess: {},
  ChoseGuideStep: { step: Guide },
  ClosedGuide: {},
  UnavailableAccess: { mode: Schema.Literals(["disabled", "misconfigured"]) },
  LoadedHousehold: { mode: Schema.Literals(["protected", "demo"]), household: AdminHousehold },
  FailedAccess: { signIn: Schema.Boolean },
  UpdatedName: { name: Schema.String },
  SubmittedName: {},
  SavedName: { household: AdminHousehold },
  FailedSave: {},
  ForbiddenSave: {},
  RejectedVersion: {},
  KeptName: {},
  DiscardedName: {},
});

/** A protected GET may prompt for credentials. Only mount and explicit user actions issue it. */
export class LoadAdmin extends Command.Service<LoadAdmin>()("admin/LoadAdmin", {
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      AdminApi,
      ({ admin }) =>
        () =>
          Effect.gen(function* () {
            const { mode } = yield* admin.access().pipe(Effect.timeout("6 seconds"));

            if (mode === "disabled" || mode === "misconfigured")
              return Message.UnavailableAccess({ mode });
            const household = yield* admin.get();

            return Message.LoadedHousehold({ mode, household });
          }).pipe(
            Effect.catch((error) =>
              Effect.succeed(
                Message.FailedAccess({ signIn: Predicate.isTagged(error, "AdminRequired") }),
              ),
            ),
          ),
    ),
  );
}

export class SaveHouseholdName extends Command.Service<SaveHouseholdName>()(
  "admin/SaveHouseholdName",
  {
    args: { name: Schema.String, version: AdminHousehold.fields.version },
    success: Message,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      AdminApi,
      ({ admin }) =>
        (payload) =>
          admin.update({ payload }).pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: (household) => Message.SavedName({ household }),
              onFailure: (error) => {
                if (Predicate.isTagged(error, "Conflict")) return Message.RejectedVersion();

                if (Predicate.isTagged(error, "AdminForbidden")) return Message.ForbiddenSave();

                if (Predicate.isTagged(error, "AdminRequired")) {
                  return Message.FailedAccess({ signIn: true });
                }

                return Message.FailedSave();
              },
            }),
          ),
    ),
  );
}

const Phase = Schema.Literals([
  "loading",
  "signIn",
  "unavailable",
  "editing",
  "saving",
  "saved",
  "failed",
  "forbidden",
  "conflict",
  "review",
]);

const isName = Schema.is(AdminHousehold.fields.name);

const AdminPageModel = Schema.Struct({
  guide: Schema.NullOr(Guide),
  mode: Schema.NullOr(AdminAccess.fields.mode),
  saved: Schema.NullOr(AdminHousehold),
  draft: Schema.NullOr(
    Schema.Struct({ name: Schema.String, version: AdminHousehold.fields.version }),
  ),
  phase: Phase,
});

function nameWrite({ draft, saved, phase }: typeof AdminPageModel.Type) {
  if (saved === null || draft === null || (phase !== "editing" && phase !== "failed")) return null;

  const name = draft.name.trim();

  return draft.version === saved.version && isName(name) && name !== saved.name
    ? { name, version: saved.version }
    : null;
}

export const AdminPageNoDeps = Html.component({
  name: "AdminPage",
  props: Schema.Struct({
    boardView: Schema.optional(Schema.String),
    wall: Schema.Boolean,
    householdTimeZone: HouseholdTimeZoneState,
  }),
  model: AdminPageModel,
  restore: false,
  message: Message,
}).make({
  init: ($) =>
    $.set({ guide: null, mode: null, saved: null, draft: null, phase: "loading" }).run(
      LoadAdmin.make(),
    ),
  head: () => [Head.title("Household administration · fridgedoor")],
  update: {
    ChoseGuideStep: ($, { step }) =>
      $.evolve({ guide: step }).run(HtmlCommand.focus(guideHeading, () => Component.noop)),
    ClosedGuide: ($) =>
      $.evolve({ guide: null }).run(HtmlCommand.focus(guideButton, () => Component.noop)),
    RequestedAccess: ($) =>
      $.model.phase === "loading" || $.model.phase === "saving"
        ? $.model
        : $.evolve({ phase: "loading" }).run(LoadAdmin.make()),
    UnavailableAccess: ($, { mode }) => $.evolve({ mode, saved: null, phase: "editing" }),
    FailedAccess: ($, { signIn }) => $.evolve({ phase: signIn ? "signIn" : "unavailable" }),
    LoadedHousehold: ($, { mode, household }) => {
      const { draft } = $.model;
      const keep = draft !== null && draft.name.trim() !== (household.name ?? "");

      return $.evolve({
        mode,
        saved: household,
        draft: keep ? draft : null,
        phase: keep && draft.version !== household.version ? "review" : "editing",
      });
    },
    UpdatedName: ($, { name }) =>
      $.model.saved === null
        ? $.model
        : $.evolve({
            draft:
              name === "" && $.model.saved.name === null
                ? null
                : { name, version: $.model.draft?.version ?? $.model.saved.version },
            phase:
              $.model.phase === "saved" || $.model.phase === "failed" ? "editing" : $.model.phase,
          }),
    SubmittedName: ($) => {
      const payload = nameWrite($.model);

      return payload === null
        ? $.model
        : $.evolve({ phase: "saving" }).run(SaveHouseholdName.make(payload));
    },
    SavedName: ($, { household }) => $.evolve({ phase: "saved", saved: household, draft: null }),
    ForbiddenSave: ($) => $.evolve({ phase: "forbidden" }),
    FailedSave: ($) => $.evolve({ phase: "failed" }),
    RejectedVersion: ($) => $.evolve({ phase: "conflict" }),
    KeptName: ($) =>
      $.model.saved !== null && $.model.draft !== null
        ? $.evolve({
            phase: "editing",
            draft: { ...$.model.draft, version: $.model.saved.version },
          }).run(focusSave)
        : $.model,
    DiscardedName: ($) => $.evolve({ draft: null, phase: "editing" }).run(focusSave),
  },
  view: (h, model) => {
    const { mode, saved, draft, phase, guide } = model;
    const step = guide === null || guide === "overview" ? null : guideSteps[guide];
    const zone = h.props.householdTimeZone;

    return SetupProgress(h, {
      view: ({ openEditors }) => {
        const drafts = [...openEditors];

        if (draft !== null && (draft.name !== saved?.name || phase === "review"))
          drafts.push("name");
        const loading = phase === "loading";
        const saving = phase === "saving";
        const signIn = phase === "signIn";
        const invalid = draft !== null && !isName(draft.name.trim());

        const authorized = saved !== null && !loading && !signIn && phase !== "unavailable";
        const hint = h.id("name-hint");
        const retry = h.id("admin-retry");
        const heading = h.id("setup-heading");

        const refresh = h.button
          .key("refresh")
          .class("editor-button")
          .attr("type", "button")
          .id(retry)
          .attr("aria-disabled", loading || saving ? "true" : undefined)
          .on("click", Message.RequestedAccess())
          .children(signIn ? "Sign in again" : saved === null ? "Retry access" : "Refresh access");

        return h.div
          .class("settings-page admin-page")
          .onMount(
            KeepPanelFocus({
              controls: authorized ? ["name"] : [],
              fallbackId: authorized && guide !== null ? heading : retry,
            }),
          )
          .attr("data-density", h.props.wall ? "wall" : undefined)
          .children(
            h.h1("Household administration"),
            authorized &&
              mode === "demo" &&
              h.p
                .key("demo")
                .attr("role", "status")
                .children(
                  "Open public demo. Anyone can edit this household. Use sample data only.",
                ),
            authorized &&
              (guide === null
                ? h.button
                    .key("guide")
                    .ref(guideButton)
                    .class("editor-button setup-button")
                    .attr("type", "button")
                    .on("click", Message.ChoseGuideStep({ step: "overview" }))
                    .children("Guided setup")
                : h.h2
                    .key("step")
                    .id(heading)
                    .ref(guideHeading)
                    .attr("tabindex", "-1")
                    .class("setup-title")
                    .children(step?.title ?? "Set up your household")),
            authorized &&
              guide === "overview" &&
              SetupSummary(h, {
                props: {
                  name: saved.name,
                  zone,
                  wall: h.props.wall,
                  boardView: h.props.boardView,
                  drafts,
                },
                onEmit: {
                  ChoseStep: ({ step }) => Message.ChoseGuideStep({ step }),
                  ClosedGuide: () => Message.ClosedGuide(),
                },
              }),
            h.form
              .key("household-name")
              .attr("hidden", authorized && guide !== null && guide !== "name" ? "" : undefined)
              .class("settings-panel")
              .on("submit", Message.SubmittedName())
              .children(
                mode === "disabled" &&
                  phase === "editing" &&
                  h.p(
                    "Administration is disabled. Edit members and the time zone in Settings. Ask the server operator to enable administrator access to name this household.",
                  ),
                mode === "misconfigured" &&
                  phase === "editing" &&
                  h.p
                    .attr("role", "alert")
                    .children(
                      "Administration is unavailable. Ask the server operator to check the administrator credentials. Both an email address and a password are required.",
                    ),
                loading && h.p.attr("role", "status").children("Checking administrator access…"),
                signIn &&
                  h.p
                    .attr("role", "alert")
                    .children(
                      "Administrator sign-in is required. Use your browser’s sign-in prompt to continue.",
                    ),
                phase === "unavailable" &&
                  h.p
                    .attr("role", "alert")
                    .children(
                      "Couldn’t load household administration. Check the server and try again.",
                    ),
                authorized &&
                  h.div(
                    h.label.class("editor-field").children(
                      "Household name",
                      h.input
                        .value(draft?.name ?? saved.name ?? "")
                        .attrs({
                          "aria-invalid": invalid ? "true" : undefined,
                          "aria-describedby": hint,
                        })
                        .attr("readonly", saving ? "" : undefined)
                        .on("input", ({ value }) => Message.UpdatedName({ name: value })),
                    ),
                    h.p
                      .id(hint)
                      .attr("role", invalid ? "alert" : undefined)
                      .children("Use 1–100 characters, excluding leading and trailing spaces."),
                    saving && h.p.attr("role", "status").children("Saving household name…"),
                    phase === "saved" &&
                      h.p.attr("role", "status").children("Household name saved."),
                    phase === "forbidden" &&
                      h.p
                        .attr("role", "alert")
                        .children(
                          "The server denied this change. Refresh access and check the server configuration.",
                        ),
                    phase === "failed" &&
                      h.p
                        .attr("role", "alert")
                        .children(
                          "Couldn’t confirm the save. Refresh to check the current name or try again.",
                        ),
                    phase === "conflict" &&
                      h.p
                        .attr("role", "alert")
                        .children(
                          "The household name changed on another device. Refresh to compare it with your draft.",
                        ),
                    phase === "review" &&
                      h.p
                        .attr("role", "alert")
                        .children(
                          `Current name: ${saved.name ?? "Unnamed"}. Keep your draft to save it or discard it to use the current name.`,
                        ),
                  ),
                h.div.class("editor-actions").children(
                  (!authorized || guide === null || guide === "name") && refresh,
                  phase === "review" &&
                    h.button
                      .key("keep")
                      .class("editor-button")
                      .attr("type", "button")
                      .on("click", Message.KeptName())
                      .children("Keep my draft"),
                  saved !== null &&
                    draft !== null &&
                    (phase === "review" || phase === "editing" || phase === "failed") &&
                    h.button
                      .key("discard")
                      .class("editor-button")
                      .attr("type", "button")
                      .on("click", Message.DiscardedName())
                      .children("Discard draft"),
                  authorized &&
                    h.button
                      .key("save")
                      .class("editor-button editor-primary")
                      .attr("type", "submit")
                      .ref(saveButton)
                      .attr("aria-disabled", nameWrite(model) === null ? "true" : undefined)
                      .children("Save name"),
                ),
              ),
            saved !== null &&
              h.div
                .key("household-editors")
                .class("admin-editors")
                .attr(
                  "hidden",
                  authorized && guide !== "overview" && guide !== "name" ? undefined : "",
                )
                .children(
                  h.div
                    .attr("hidden", guide === null || guide === "members" ? undefined : "")
                    .children(
                      guide === "members" &&
                        h.p(
                          "Add the people who share your home. Members can own chores and calendars without signing in.",
                        ),
                      HouseholdSettings(h, { key: "members", props: { live: true } }),
                    ),
                  h.div
                    .attr("hidden", guide === null || guide === "zone" ? undefined : "")
                    .children(
                      guide === "zone" &&
                        h.p(
                          "Keep each device’s local time or save one time zone for the household.",
                        ),
                      HouseholdTimeZoneSettings(h, { key: "zone", props: zone }),
                    ),
                  guide !== null &&
                    h.div.attr("hidden", guide === "calendars" ? undefined : "").children(
                      h.p(
                        "Anyone on your household network can manage calendars. Create a shared calendar or add an ICS subscription if a feed is available. You can also skip this step.",
                      ),
                      zone.failed &&
                        h.p
                          .attr("role", "alert")
                          .children(
                            "Couldn’t check the board time zone. Open Time zone from the setup overview to retry before adding a calendar.",
                          ),
                      h.details
                        .class("setup-instructions")
                        .children(
                          h.summary("Google Calendar and CalDAV"),
                          h.p(
                            "Ask the server operator to connect Google with the Google Calendar helper or connect CalDAV through the API. Then use the calendar API to add calendars from that account.",
                          ),
                          h.p(
                            "See the Google and CalDAV setup guides in the project documentation. Keep account details and private links out of the demo.",
                          ),
                        ),
                      CalendarSettings(h, {
                        props: {
                          live: true,
                          timeZone:
                            zone.failed || zone.saved === null
                              ? null
                              : (zone.saved.timeZone ?? zone.deviceTimeZone),
                        },
                      }),
                    ),
                ),
            saved !== null &&
              h.div
                .key("displays")
                .attr("hidden", authorized && guide === null ? undefined : "")
                .children(NamedDisplays(h, {})),
            authorized &&
              step !== null &&
              h.div
                .key("step-controls")
                .class("editor-actions setup-actions")
                .children(
                  (guide === "members" || guide === "zone") && refresh,
                  guide !== "calendars" &&
                    h.button
                      .class("editor-button")
                      .attr("type", "button")
                      .on("click", Message.ChoseGuideStep({ step: "overview" }))
                      .children("Setup overview"),
                  h.button
                    .class("editor-button editor-primary")
                    .attr("type", "button")
                    .on("click", Message.ChoseGuideStep({ step: step.next }))
                    .children(step.action),
                ),
          );
      },
    });
  },
});

export const AdminPage = AdminPageNoDeps.pipe(
  Component.provide(
    Layer.merge(LoadAdmin.layer, SaveHouseholdName.layer).pipe(Layer.provide(AdminApi.layer)),
  ),
);
