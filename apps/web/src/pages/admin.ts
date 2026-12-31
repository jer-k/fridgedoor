import { refreshCw } from "#components/ui/icons/refresh-cw";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Text } from "#components/ui/text";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { PageHeader } from "#components/ui/page-header";
import { AdminAccess, AdminHousehold } from "@fridgedoor/domain/admin";
import { Clock, Effect, Layer, Predicate, Schema } from "effect";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { CalendarSettings } from "#calendars/components/calendar-settings";
import { SetupSummary } from "#household/components/setup-summary";
import { SetupProgress, SetupStep } from "#household/components/setup-progress";
import { HouseholdSettings } from "#household/components/household-settings";
import { HouseholdTimeZoneSettings } from "#household/components/household-time-zone-settings";
import { HouseholdTimeZoneState } from "#household/components/household-time-zone-scope";
import { LibraryAdmin } from "#photos/components/library-admin";
import { NamedDisplays } from "#displays/components/named-displays";
import { AdminApi } from "#api/services/api";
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
  { title: string; next: typeof Guide.Type; action: `Next: ${string}` | "Review setup" }
>;

const Message = UiSchema.TaggedEnum({
  RequestedAccess: {},
  ChoseGuideStep: { step: Guide },
  ClosedGuide: {},
  UnavailableAccess: { mode: Schema.Literals(["disabled", "misconfigured"]) },
  LoadedHousehold: {
    mode: Schema.Literals(["protected", "demo"]),
    household: AdminHousehold,
    photos: Schema.Boolean,
  },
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
            const deadline = (yield* Clock.currentTimeMillis) + 5000;

            const { mode, householdPhotos } = yield* admin
              .access()
              .pipe(Effect.timeout("5 seconds"));

            if (mode === "disabled" || mode === "misconfigured")
              return Message.UnavailableAccess({ mode });

            const household = yield* mode === "protected"
              ? admin.get()
              : admin
                  .get()
                  .pipe(Effect.timeout(Math.max(0, deadline - (yield* Clock.currentTimeMillis))));

            return Message.LoadedHousehold({ mode, household, photos: householdPhotos === true });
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
            Effect.timeout("5 seconds"),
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

const nameRule = "Use 1–100 characters, excluding leading and trailing spaces.";

const AdminPageModel = Schema.Struct({
  guide: Schema.NullOr(Guide),
  mode: Schema.NullOr(AdminAccess.fields.mode),
  photos: Schema.Boolean,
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
    $.set({
      guide: null,
      photos: false,
      mode: null,
      saved: null,
      draft: null,
      phase: "loading",
    }).run(LoadAdmin.make()),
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
    LoadedHousehold: ($, { mode, household, photos }) => {
      const { draft } = $.model;
      const keep = draft !== null && draft.name.trim() !== (household.name ?? "");

      return $.evolve({
        mode,
        photos,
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
    DiscardedName: ($) => $.evolve({ draft: null, phase: "editing" }),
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
        const retry = h.id("admin-retry");
        const heading = h.id("setup-heading");

        const retryAccess = saved === null || phase === "unavailable";

        const needsWords =
          signIn ||
          retryAccess ||
          ((phase === "forbidden" || phase === "failed" || phase === "conflict") &&
            (guide === null || guide === "name"));

        const refresh = needsWords
          ? Button(h, {
              key: "refresh",
              id: retry,
              label: signIn ? "Sign in again" : retryAccess ? "Try again" : "Refresh access",
              accessibleLabel:
                !signIn && retryAccess ? "Try again to load administrator access" : undefined,
              disabled: saving,
              pending: loading,
              onPress: Message.RequestedAccess(),
            })
          : Button(h, {
              iconOnly: true,
              key: authorized && guide !== null && guide !== "name" ? "step-refresh" : "refresh",
              id: retry,
              label: "Refresh access",
              icon: refreshCw,
              disabled: saving,
              keepFocusWhenDisabled: true,
              pending: loading,
              onPress: Message.RequestedAccess(),
            });

        const guideStart = Button(h, {
          label: "Guided setup",
          ref: guideButton,
          onPress: Message.ChoseGuideStep({ step: "overview" }),
        });

        const note = (text: string) => Text(h, { tone: "muted", children: [text] });

        const status = (text: string) =>
          Text(h, { tone: "muted", element: h.p.attr("role", "status"), children: [text] });

        const nameField =
          authorized &&
          Field(h, {
            key: "household-name",
            label: "Household name",
            hint: invalid ? undefined : nameRule,
            error: invalid ? nameRule : undefined,
            control: (field) =>
              Input(h, {
                field,
                value: draft?.name ?? saved.name ?? "",
                readOnly: saving,
                onInput: (value) => Message.UpdatedName({ name: value }),
              }),
          });

        const accessIssue =
          mode === "misconfigured" && phase === "editing"
            ? "Administration is unavailable. Ask the server operator to check the administrator credentials. Both an email address and a password are required."
            : signIn
              ? "Administrator sign-in is required. Use your browser’s sign-in prompt to continue."
              : phase === "unavailable"
                ? "Couldn’t load household administration. Check the server and try again."
                : undefined;

        const saveIssue = !authorized
          ? undefined
          : phase === "forbidden"
            ? "The server denied this change. Refresh access and check the server configuration."
            : phase === "failed"
              ? "Couldn’t confirm the save. Refresh to check the current name or try again."
              : phase === "conflict"
                ? "The household name changed on another device. Refresh to compare it with your draft."
                : phase === "review"
                  ? `Current name: ${saved.name ?? "Unnamed"}. Keep your draft to save it or discard it to use the current name.`
                  : undefined;

        const issue = Alert(h, { tone: "danger", live: true, message: accessIssue ?? saveIssue });

        const keep = Button(h, {
          key: "keep",
          label: "Keep",
          accessibleLabel: "Keep my draft",
          onPress: Message.KeptName(),
        });

        const discard = Button(h, {
          key: "discard",
          label: "Discard",
          accessibleLabel: "Discard draft",
          onPress: Message.DiscardedName(),
        });

        const save = Button(h, {
          key: "save",
          label: "Save",
          accessibleLabel: "Save name",
          variant: "primary",
          type: "submit",
          ref: saveButton,
          disabled: nameWrite(model) === null,
          pending: saving,
        });

        const iconRefresh =
          !needsWords &&
          !(authorized && (guide === "overview" || guide === "calendars")) &&
          refresh;

        const nameCard = Card(h, {
          children: [
            mode === "disabled" &&
              phase === "editing" &&
              note(
                "Administration is disabled. Edit members and the time zone in Settings. Ask the server operator to enable administrator access to name this household.",
              ),
            loading && status("Checking administrator access…"),
            nameField && h.div.key("name").children(nameField),
            saving && status("Saving household name…"),
            phase === "saved" && authorized && status("Household name saved."),
            issue,
            (authorized || needsWords) &&
              Row(h, {
                element: h.div.key("actions"),
                justify: "end",
                children: [
                  needsWords && refresh,
                  phase === "review" && keep,
                  saved !== null &&
                    draft !== null &&
                    (phase === "review" || phase === "editing" || phase === "failed") &&
                    discard,
                  authorized && save,
                ],
              }),
          ],
        });

        const header = PageHeader(h, { title: "Household administration" });

        const overview = Button(h, {
          label: "Setup overview",
          onPress: Message.ChoseGuideStep({ step: "overview" }),
        });

        const next =
          step !== null &&
          Button(h, {
            label: step.next === "overview" ? "Review" : "Next",
            accessibleLabel: step.action,
            onPress: Message.ChoseGuideStep({ step: step.next }),
          });

        const intro = (text: string) => Text(h, { children: [text] });

        return h.div
          .class("settings-page")
          .onMount(
            KeepPanelFocus({
              controls: [authorized ? "name" : "", needsWords ? "words" : "icon"],
              fallbackId: authorized && guide !== null ? heading : retry,
            }),
          )
          .attr("data-density", h.props.wall ? "wall" : undefined)
          .children(
            h.div.class("settings-header").children(header),
            Stack(h, {
              gap: "large",
              children: [
                authorized &&
                  mode === "demo" &&
                  Text(h, {
                    element: h.p.key("demo").attr("role", "status"),
                    children: [
                      "Open public demo. Anyone can edit this household. Use sample data only.",
                    ],
                  }),
                saved !== null &&
                  !signIn &&
                  phase !== "unavailable" &&
                  Row(h, {
                    element: h.div.key("guide"),
                    grow: authorized && guide !== null && iconRefresh ? "first" : undefined,
                    justify: "between",
                    children: [
                      authorized &&
                        (guide === null
                          ? guideStart
                          : h.h2
                              .key("step")
                              .id(heading)
                              .ref(guideHeading)
                              .attr("tabindex", "-1")
                              .class("setup-title")
                              .children(step?.title ?? "Set up your household")),
                      iconRefresh,
                    ],
                  }),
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
                  .on("submit", Message.SubmittedName())
                  .children(nameCard),
                saved !== null &&
                  h.div
                    .key("household-editors")

                    .attr(
                      "hidden",
                      authorized && guide !== "overview" && guide !== "name" ? undefined : "",
                    )
                    .children(
                      Stack(h, {
                        gap: "large",
                        children: [
                          h.div
                            .attr("hidden", guide === null || guide === "members" ? undefined : "")
                            .children(
                              Stack(h, {
                                children: [
                                  guide === "members" &&
                                    intro(
                                      "Add the people who share your home. Members can own chores and calendars without signing in.",
                                    ),
                                  HouseholdSettings(h, {
                                    key: "members",
                                    props: { live: true, reserveRoster: true },
                                  }),
                                ],
                              }),
                            ),
                          h.div
                            .attr("hidden", guide === null || guide === "zone" ? undefined : "")
                            .children(
                              Stack(h, {
                                children: [
                                  guide === "zone" &&
                                    intro(
                                      "Keep each device’s local time or save one time zone for the household.",
                                    ),
                                  HouseholdTimeZoneSettings(h, { key: "zone", props: zone }),
                                ],
                              }),
                            ),
                          guide !== null &&
                            h.div.attr("hidden", guide === "calendars" ? undefined : "").children(
                              Stack(h, {
                                children: [
                                  intro(
                                    "Anyone on your household network can manage calendars. Create a shared calendar or add an ICS subscription if a feed is available. You can also skip this step.",
                                  ),
                                  Alert(h, {
                                    tone: "danger",
                                    live: true,
                                    message: zone.failed
                                      ? "Couldn’t check the board time zone. Open Time zone from the setup overview to retry before adding a calendar."
                                      : undefined,
                                  }),
                                  h.details
                                    .class("setup-instructions")
                                    .children(
                                      h.summary("Google Calendar and CalDAV"),
                                      intro(
                                        "Ask the server operator to connect Google with the Google Calendar helper or connect CalDAV through the API. Then use the calendar API to add calendars from that account.",
                                      ),
                                      intro(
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
                                ],
                              }),
                            ),
                        ],
                      }),
                    ),
                saved !== null &&
                  h.div
                    .key("displays")
                    .attr("hidden", authorized && guide === null ? undefined : "")
                    .children(
                      Stack(h, {
                        gap: "large",
                        children: [
                          NamedDisplays(h, {}),
                          authorized && mode === "protected" && model.photos && LibraryAdmin(h, {}),
                        ],
                      }),
                    ),
                authorized &&
                  step !== null &&
                  Row(h, {
                    element: h.div.key("step-controls"),
                    justify: "between",
                    children: [guide !== "calendars" && overview, next],
                  }),
              ],
            }),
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
