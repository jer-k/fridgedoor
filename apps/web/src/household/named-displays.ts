import { DisplayName, NamedDisplay, pairingAlphabet } from "@fridgedoor/domain/display-pairing";
import {
  DisplayDensity,
  DisplayId,
  DisplayLaunch,
  DisplayVersion,
  DisplayWrite,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Predicate, Redacted, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { NamedDisplaysApi } from "../services/api.ts";
import { adminWriteError } from "./admin-error.ts";
import "./named-displays.css";

const link = { linkId: DisplayId, revision: DisplayVersion };

const approval = { name: DisplayName, code: Schema.Redacted(Schema.String) };

const Displays = Schema.Array(NamedDisplay);

const Action = Schema.Literals(["edit", "unlink"]);

const Draft = Schema.Struct({
  action: Action,
  original: NamedDisplay,
  name: Schema.String,
  preferences: DisplayWrite,
});

const Model = Schema.Struct({
  phase: Schema.Literals(["closed", "loading", "ready", "writing", "stale"]),
  displays: Displays,
  draft: Schema.NullOr(Draft),
  approvalName: Schema.String,
  codeAttempt: Schema.Natural,
  error: Schema.NullOr(Schema.String),
  notice: Schema.NullOr(Schema.String),
});

type Model = typeof Model.Type;

const Message = UiSchema.TaggedEnum({
  RequestedDisplays: {},
  ClosedDisplays: {},
  LoadedDisplays: { displays: Displays },
  UpdatedApprovalName: { name: Schema.String },
  SubmittedApproval: { code: approval.code },
  SelectedDisplay: { action: Action, linkId: DisplayId },
  ChangedName: { name: Schema.String },
  ChangedPreferences: {
    launch: Schema.optional(DisplayLaunch),
    density: Schema.optional(DisplayDensity),
    wallIdleReturn: Schema.optional(Schema.Boolean),
  },
  CanceledChange: {},
  SubmittedEdit: {},
  ConfirmedUnlink: {},
  ApprovedDisplay: { display: NamedDisplay },
  SavedDisplay: { display: NamedDisplay },
  UnlinkedDisplay: { linkId: DisplayId },
  FailedRequest: { reason: Schema.String, refresh: Schema.Boolean },
});

const failed = (reason: string, refresh = true) => Message.FailedRequest({ reason, refresh });

class ListDisplays extends Command.Service<ListDisplays>()("household/ListDisplays", {
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      NamedDisplaysApi,
      ({ namedDisplays }) =>
        () =>
          namedDisplays.list().pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: (displays) => Message.LoadedDisplays({ displays }),
              onFailure: (error) =>
                failed(
                  adminWriteError(error) ??
                    "Couldn’t load displays. Refresh displays to try again.",
                ),
            }),
          ),
    ),
  );
}

class ApproveDisplay extends Command.Service<ApproveDisplay>()("household/ApproveDisplay", {
  args: approval,
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      NamedDisplaysApi,
      ({ namedDisplays }) =>
        (payload) =>
          namedDisplays.approve({ payload }).pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: (display) => Message.ApprovedDisplay({ display }),
              onFailure: (error) => {
                if (Predicate.isTagged(error, "PairingLimited"))
                  return failed(
                    "Too many pairing attempts. Wait a few minutes before trying again.",
                    false,
                  );

                if (Predicate.isTagged(error, "Conflict"))
                  return failed(
                    "The code is invalid, expired or already used. Refresh displays to check for a link before requesting a new code.",
                  );

                return failed(
                  adminWriteError(error) ??
                    "Couldn’t confirm approval. Refresh displays to see if the display linked before trying again.",
                );
              },
            }),
          ),
    ),
  );
}

function failedChange(error: { readonly _tag: string }) {
  if (Predicate.isTagged(error, "Conflict"))
    return failed(
      "This display changed or was unlinked elsewhere. Refresh displays and review the current link.",
    );

  return failed(
    adminWriteError(error) ??
      "Couldn’t confirm the change. Refresh displays and check the current settings before trying again.",
  );
}

class UpdateDisplay extends Command.Service<UpdateDisplay>()("household/UpdateDisplay", {
  args: { ...link, name: DisplayName, preferences: DisplayWrite },
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      NamedDisplaysApi,
      ({ namedDisplays }) =>
        (payload) =>
          namedDisplays.update({ payload }).pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: (display) => Message.SavedDisplay({ display }),
              onFailure: failedChange,
            }),
          ),
    ),
  );
}

class UnlinkDisplay extends Command.Service<UnlinkDisplay>()("household/UnlinkDisplay", {
  args: link,
  success: Message,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      NamedDisplaysApi,
      ({ namedDisplays }) =>
        (payload) =>
          namedDisplays.unlink({ payload }).pipe(
            Effect.timeout("6 seconds"),
            Effect.match({
              onSuccess: () => Message.UnlinkedDisplay({ linkId: payload.linkId }),
              onFailure: failedChange,
            }),
          ),
    ),
  );
}

const isName = Schema.is(DisplayName);

const isLaunch = Schema.is(DisplayLaunch);

const isDensity = Schema.is(DisplayDensity);

const busy = ({ phase }: Model) => phase === "loading" || phase === "writing";

function reviewIssue(displays: Model["displays"], { original, action }: typeof Draft.Type) {
  const current = displays.find((display) => display.linkId === original.linkId);

  if (!current || current.preferences.id !== original.preferences.id)
    return "The original link is gone. Cancel and check the list for a new link.";

  if (
    current.revision !== original.revision ||
    current.preferences.version !== original.preferences.version
  )
    return action === "edit"
      ? "This display changed. Compare your draft with the list below, then cancel and start again."
      : "This display changed. Cancel and review the current link before unlinking it.";

  return null;
}

function reviewedDraft({ phase, displays, draft }: Model) {
  return phase === "ready" && draft !== null && reviewIssue(displays, draft) === null
    ? draft
    : null;
}

function editPayload(model: Model) {
  const draft = reviewedDraft(model);

  if (draft?.action !== "edit") return null;
  const name = draft.name.trim();
  const { original, preferences } = draft;
  const { linkId, revision, preferences: previous } = original;

  if (
    !isName(name) ||
    (name === original.name &&
      preferences.launch === previous.launch &&
      preferences.density === previous.density &&
      preferences.wallIdleReturn === previous.wallIdleReturn)
  )
    return null;

  return { name, linkId, revision, preferences };
}

const editorHeading = Html.ref("DisplayEditorHeading", "h3");

const rowButton = Html.ref("DisplayAction", "button");

const refresh = Html.ref("RefreshDisplays", "button");

const codeField = Html.ref("PairingCode", "input");

const focusRefresh = HtmlCommand.focus(refresh, () => Component.noop);

const focusCode = HtmlCommand.focus(codeField, () => Component.noop);

const clear = { error: null, notice: null };

const initial: Model = {
  phase: "closed",
  displays: [],
  draft: null,
  approvalName: "",
  codeAttempt: 0,
  ...clear,
};

export const NamedDisplaysNoDeps = Html.component({
  name: "NamedDisplays",
  model: Model,
  message: Message,
  restore: false,
}).make({
  init: () => initial,
  update: {
    RequestedDisplays: ($) =>
      busy($.model) ? $.model : $.evolve({ phase: "loading", ...clear }).run(ListDisplays.make()),
    ClosedDisplays: ($) => (busy($.model) || $.model.draft !== null ? $.model : initial),
    LoadedDisplays: ($, { displays }) => $.evolve({ displays, phase: "ready", ...clear }),
    UpdatedApprovalName: ($, { name }) => $.evolve({ approvalName: name }),
    SubmittedApproval: ($, { code }) => {
      const { phase, draft, approvalName } = $.model;
      const name = approvalName.trim();

      if (phase !== "ready" || draft !== null || !isName(name)) return $.model;
      const compact = Redacted.value(code).replace(/[\s-]/gu, "");

      if (
        compact.length !== 8 ||
        !Array.from(compact).every(
          (char) => pairingAlphabet.includes(char) || pairingAlphabet.toLowerCase().includes(char),
        )
      )
        return $.evolve({
          error: "Enter all 8 characters. Codes never use I, O, 0 or 1.",
          notice: null,
        }).run(focusCode);

      return $.evolve({ phase: "writing", codeAttempt: $.model.codeAttempt + 1, ...clear }).run(
        ApproveDisplay.make({ name, code: Redacted.make(compact.toUpperCase()) }),
      );
    },
    ApprovedDisplay: ($, { display }) =>
      $.evolve({
        displays: [
          display,
          ...$.model.displays.filter((entry) => entry.preferences.id !== display.preferences.id),
        ],
        phase: "ready",
        approvalName: "",
        notice: "Display approved.",
      }).run(HtmlCommand.focus(rowButton.at("edit").at(display.linkId), () => Component.noop)),
    SelectedDisplay: ($, { action, linkId }) => {
      const original = $.model.displays.find((display) => display.linkId === linkId);

      if ($.model.phase !== "ready" || $.model.draft !== null || !original) return $.model;
      const { version, launch, density, wallIdleReturn } = original.preferences;

      return $.evolve({
        draft: {
          action,
          original,
          name: original.name,
          preferences: { version, launch, density, wallIdleReturn },
        },
        ...clear,
      }).run(HtmlCommand.focus(editorHeading, () => Component.noop));
    },
    ChangedName: ($, { name }) => {
      const draft = reviewedDraft($.model);

      return draft?.action === "edit" ? $.evolve({ draft: { ...draft, name } }) : $.model;
    },
    ChangedPreferences: ($, { launch, density, wallIdleReturn }) => {
      const draft = reviewedDraft($.model);

      if (draft?.action !== "edit") return $.model;
      const previous = draft.preferences;

      return $.evolve({
        draft: {
          ...draft,
          preferences: {
            version: previous.version,
            launch: launch ?? previous.launch,
            density: density ?? previous.density,
            wallIdleReturn: wallIdleReturn ?? previous.wallIdleReturn,
          },
        },
      });
    },
    CanceledChange: ($) => {
      const { draft, phase } = $.model;

      if (draft === null || busy($.model)) return $.model;
      const { action, original } = draft;

      return $.evolve({ draft: null }).run(
        phase === "ready" && $.model.displays.some((entry) => entry.linkId === original.linkId)
          ? HtmlCommand.focus(rowButton.at(action).at(original.linkId), () => Component.noop)
          : focusRefresh,
      );
    },
    SubmittedEdit: ($) => {
      const payload = editPayload($.model);

      return payload === null
        ? $.model
        : $.evolve({ phase: "writing", ...clear }).run(UpdateDisplay.make(payload));
    },
    ConfirmedUnlink: ($) => {
      const draft = reviewedDraft($.model);

      if (draft?.action !== "unlink") return $.model;
      const { linkId, revision } = draft.original;

      return $.evolve({ phase: "writing", ...clear }).run(UnlinkDisplay.make({ linkId, revision }));
    },
    SavedDisplay: ($, { display }) =>
      $.evolve({
        phase: "ready",
        draft: null,
        notice: "Display saved.",
        displays: $.model.displays.map((entry) =>
          entry.linkId === display.linkId ? display : entry,
        ),
      }).run(HtmlCommand.focus(rowButton.at("edit").at(display.linkId), () => Component.noop)),
    UnlinkedDisplay: ($, { linkId }) =>
      $.evolve({
        phase: "ready",
        draft: null,
        notice: "Display unlinked.",
        displays: $.model.displays.filter((entry) => entry.linkId !== linkId),
      }).run(focusRefresh),
    FailedRequest: ($, { reason, refresh }) =>
      $.evolve({
        phase: refresh ? "stale" : "ready",
        error: reason,
      }).run(refresh ? focusRefresh : focusCode),
  },
  view: (h, model) => {
    const { phase, draft, displays, error, notice } = model;
    const open = phase !== "closed";
    const panel = h.id("display-panel");
    const heading = h.id("displays");

    return h.section
      .class("settings-panel named-displays")
      .attr("aria-labelledby", heading)
      .children(
        h.h2.id(heading).children("Displays"),
        h.div.class("editor-actions").children(
          h.button
            .class("editor-button")
            .attrs({
              type: "button",
              "aria-expanded": open ? "true" : "false",
              "aria-controls": panel,
              "aria-disabled": busy(model) || draft !== null ? "true" : undefined,
            })
            .on("click", open ? Message.ClosedDisplays() : Message.RequestedDisplays())
            .children(open ? "Close displays" : "Manage displays"),
          open &&
            h.button
              .class("editor-button")
              .ref(refresh)
              .attrs({ type: "button", "aria-disabled": busy(model) ? "true" : undefined })
              .on("click", Message.RequestedDisplays())
              .children("Refresh displays"),
        ),
        h.div
          .id(panel)
          .attr("hidden", open ? undefined : "")
          .children(
            phase === "loading" && h.p.attr("role", "status").children("Loading displays…"),
            phase === "writing" && h.p.attr("role", "status").children("Saving display changes…"),
            phase === "stale" && error !== null && h.p.attr("role", "alert").children(error),
            notice !== null && h.p.attr("role", "status").children(notice),
            open &&
              h.div.class("named-display-content").children(
                h.p(
                  "The start page and layout apply the next time the display opens Home. Idle return can change while a wall page is open. Private photos and playback approvals stay unchanged.",
                ),
                draft === null ? ApprovalForm(h, model) : DisplayEditor(h, model, draft),
                h.h3("Linked displays"),
                displays.length > 0 &&
                  h.p(
                    "Match the characters after each name to the end of the Display ID in Settings.",
                  ),
                phase === "ready" && displays.length === 0 && h.p("No displays linked yet."),
                displays.map((entry) => DisplayRow(h, model, entry)),
              ),
          ),
      );
  },
});

export const NamedDisplays = NamedDisplaysNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListDisplays.layer,
      ApproveDisplay.layer,
      UpdateDisplay.layer,
      UnlinkDisplay.layer,
    ).pipe(Layer.provide(NamedDisplaysApi.layer)),
  ),
);

type H = Html.H<typeof Message.Type>;

function ApprovalForm(h: H, { phase, approvalName, codeAttempt, error }: Model) {
  const disabled = phase !== "ready";
  const valid = isName(approvalName.trim());
  const hint = h.id("pairing-help");
  const issue = h.id("pairing-issue");
  const showIssue = phase === "ready" && error !== null;

  return h.form
    .key("approval")
    .class("named-display-form")
    .attr("method", "post")
    .on("submit", ({ fields }) =>
      Message.SubmittedApproval({ code: Redacted.make(fields["code"] ?? "") }),
    )
    .children(
      h.h3("Approve a display"),
      h.p
        .id(hint)
        .children(
          "Only approve a display you recognize. Enter the 8-character code shown in Settings on that display.",
        ),
      h.label.class("editor-field").children(
        "Display name",
        h.input
          .value(approvalName)
          .disabled(disabled)
          .attr("autocomplete", "off")
          .on("input", ({ value }) => Message.UpdatedApprovalName({ name: value })),
      ),
      approvalName !== "" &&
        !valid &&
        h.p.attr("role", "alert").children("Use 1–64 characters for the display name."),
      h.label.class("editor-field").children(
        "Pairing code",
        h.input
          .key(String(codeAttempt))
          .ref(codeField)
          .attrs({
            name: "code",
            autocomplete: "off",
            autocapitalize: "characters",
            spellcheck: "false",
            "aria-describedby": showIssue ? `${hint} ${issue}` : hint,
          })
          .disabled(disabled),
      ),
      showIssue && h.p.id(issue).attr("role", "alert").children(error),
      h.button
        .class("editor-button editor-primary")
        .attr("type", "submit")
        .disabled(disabled || !valid)
        .children("Approve display"),
    );
}

const launches = { today: "Today", calendar: "Calendar", tasks: "Tasks" };

const layouts = { wall: "Wall", standard: "Standard" };

function displayLabel({ name, preferences }: NamedDisplay, displays: Model["displays"]) {
  const suffix = preferences.id.slice(-6);

  const ambiguous = displays.some(
    (entry) => entry.preferences.id !== preferences.id && entry.preferences.id.endsWith(suffix),
  );

  return `${name} · ${ambiguous ? preferences.id : suffix}`;
}

function DisplayEditor(h: H, model: Model, draft: typeof Draft.Type) {
  const { original, action, name, preferences } = draft;
  const editing = action === "edit";
  const issue = reviewIssue(model.displays, draft);
  const disabled = reviewedDraft(model) === null;

  const change = Message.ChangedPreferences;

  return h.form
    .key(original.linkId)
    .class("named-display-form")
    .on("submit", Message.SubmittedEdit())
    .children(
      h.h3
        .ref(editorHeading)
        .attr("tabindex", "-1")
        .children(
          `${editing ? "Edit" : "Unlink"} ${displayLabel(original, model.displays)}${editing ? "" : "?"}`,
        ),
      issue !== null && h.p.attr("role", "alert").children(issue),
      editing
        ? [
            h.label.class("editor-field").children(
              "Display name",
              h.input
                .value(name)
                .disabled(disabled)
                .on("input", ({ value }) => Message.ChangedName({ name: value })),
            ),
            !isName(name.trim()) &&
              h.p.attr("role", "alert").children("Use 1–64 characters for the display name."),
            h.div.class("editor-grid").children(
              h.label.class("editor-field").children(
                "Open from home",
                h.select
                  .value(preferences.launch)
                  .disabled(disabled)
                  .on("change", ({ value }) =>
                    isLaunch(value) ? change({ launch: value }) : undefined,
                  )
                  .children(
                    DisplayLaunch.literals.map((value) =>
                      h.option.attr("value", value).children(launches[value]),
                    ),
                  ),
              ),
              h.label.class("editor-field").children(
                "Home layout",
                h.select
                  .value(preferences.density)
                  .disabled(disabled)
                  .on("change", ({ value }) =>
                    isDensity(value) ? change({ density: value }) : undefined,
                  )
                  .children(
                    DisplayDensity.literals.map((value) =>
                      h.option.attr("value", value).children(layouts[value]),
                    ),
                  ),
              ),
            ),
            h.label.class("named-display-idle").children(
              h.input
                .attr("type", "checkbox")
                .checked(preferences.wallIdleReturn)
                .disabled(disabled)
                .on("change", ({ checked }) => change({ wallIdleReturn: checked })),
              "Return to Today when idle in wall mode",
            ),
          ]
        : h.p(
            "This removes remote management. The display keeps its settings. To link it again, approve a new code.",
          ),
      h.div.class("editor-actions").children(
        h.button
          .class("editor-button")
          .attr("type", "button")
          .disabled(busy(model))
          .on("click", Message.CanceledChange())
          .children("Cancel"),
        editing
          ? h.button
              .class("editor-button editor-primary")
              .attr("type", "submit")
              .disabled(editPayload(model) === null)
              .children("Save display")
          : h.button
              .class("editor-button editor-danger")
              .attr("type", "button")
              .disabled(disabled)
              .on("click", Message.ConfirmedUnlink())
              .children("Confirm unlink"),
      ),
    );
}

const lastSeen = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function DisplayRow(h: H, model: Model, display: NamedDisplay) {
  const { linkId, preferences } = display;
  const label = displayLabel(display, model.displays);
  const heading = h.id(linkId);

  const button = (action: typeof Action.Type, title: string) =>
    h.button
      .class(action === "edit" ? "editor-button" : "editor-button editor-danger")
      .ref(rowButton.at(action).at(linkId))
      .attrs({ type: "button", "aria-label": `${title} ${label}` })
      .disabled(model.phase !== "ready" || model.draft !== null)
      .on("click", Message.SelectedDisplay({ action, linkId }))
      .children(title);

  return h.article
    .key(linkId)
    .class("named-display-row")
    .attr("aria-labelledby", heading)
    .children(
      h.h4.id(heading).children(label),
      h.p(`Last seen around ${lastSeen.format(display.lastSeen)}`),
      h.p(
        `${launches[preferences.launch]} · ${layouts[preferences.density]} · Idle return ${preferences.wallIdleReturn ? "on" : "off"}`,
      ),
      h.div.class("editor-actions").children(button("edit", "Edit"), button("unlink", "Unlink")),
    );
}
