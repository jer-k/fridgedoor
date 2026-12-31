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
import { Alert } from "../components/ui/alert.ts";
import { Button } from "../components/ui/button.ts";
import { Card } from "../components/ui/card.ts";
import { Chips } from "../components/ui/chips.ts";
import { Checkbox } from "../components/ui/checkbox.ts";
import { Field } from "../components/ui/field.ts";
import { Input } from "../components/ui/input.ts";
import { NamedDisplaysApi } from "../services/api.ts";
import { adminWriteError } from "./admin-error.ts";
import { chevronDown } from "../components/ui/icons/chevron-down.ts";
import { chevronUp } from "../components/ui/icons/chevron-up.ts";
import { refreshCw } from "../components/ui/icons/refresh-cw.ts";
import { Grid } from "../components/ui/grid.ts";
import { Heading } from "../components/ui/heading.ts";
import { pencil } from "../components/ui/icons/pencil.ts";
import { Row } from "../components/ui/row.ts";
import { Separator } from "../components/ui/separator.ts";
import { Stack } from "../components/ui/stack.ts";
import { Text } from "../components/ui/text.ts";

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

const codeRule = "Enter all 8 characters. Codes never use I, O, 0 or 1.";

const nameRule = "Use 1–64 characters for the display name.";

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
          error: codeRule,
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

    const toggle = Button(h, {
      iconOnly: true,
      key: "toggle",
      label: "Manage displays",
      icon: open ? chevronUp : chevronDown,
      variant: "quiet",
      expanded: open,
      controls: panel,
      disabled: busy(model) || draft !== null,
      keepFocusWhenDisabled: true,
      onPress: open ? Message.ClosedDisplays() : Message.RequestedDisplays(),
    });

    const reload = Button(h, {
      iconOnly: true,
      key: "reload",
      label: "Refresh displays",
      icon: refreshCw,
      ref: refresh,
      disabled: phase === "writing",
      keepFocusWhenDisabled: true,
      pending: phase === "loading",
      onPress: Message.RequestedDisplays(),
    });

    const stale = Alert(h, {
      tone: "danger",
      live: true,
      message: phase === "stale" && error !== null ? error : undefined,
    });

    const form = open && (draft === null ? ApprovalForm(h, model) : DisplayEditor(h, model, draft));

    const status = (message: string) =>
      Text(h, { element: h.p.attr("role", "status"), tone: "muted", children: [message] });

    const content =
      open &&
      Stack(h, {
        element: h.div.key("content"),
        children: [
          Text(h, {
            tone: "muted",
            children: [
              "The start page and layout apply the next time the display opens Home. Idle return can change while a wall page is open. Private photos and playback approvals stay unchanged.",
            ],
          }),
          Separator(h),
          form,
          Heading(h, { level: 3, size: "subtitle", children: ["Linked displays"] }),
          displays.length > 0 &&
            Text(h, {
              tone: "muted",
              children: [
                "Match the characters after each name to the end of the Display ID in Settings.",
              ],
            }),
          phase === "ready" &&
            displays.length === 0 &&
            Text(h, { tone: "muted", children: ["No displays linked yet."] }),
          displays.map((entry) => DisplayRow(h, model, entry)),
        ],
      });

    const body = h.div
      .id(panel)
      .attr("hidden", open ? undefined : "")
      .children(
        Stack(h, {
          children: [
            phase === "loading" && status("Loading displays…"),
            phase === "writing" && status("Saving display changes…"),
            stale,
            notice !== null && status(notice),
            content,
          ],
        }),
      );

    return Card(h, {
      title: "Displays",
      action: Row(h, { gap: "small", justify: "end", children: [open && reload, toggle] }),
      children: [body],
    });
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
  const showIssue = phase === "ready" && error !== null;

  const name = Field(h, {
    key: "name",
    label: "Display name",
    disabled,
    error: approvalName !== "" && !valid ? nameRule : undefined,
    control: (field) =>
      Input(h, {
        field,
        value: approvalName,
        onInput: (value) => Message.UpdatedApprovalName({ name: value }),
      }),
  });

  const code = Field(h, {
    key: "code",
    label: "Pairing code",
    disabled,
    hint: "Only approve a display you recognize. Enter the 8-character code shown in Settings on that display.",
    error: showIssue && error === codeRule ? codeRule : undefined,
    control: (field) =>
      Input(h, {
        field,
        formOnly: { name: "code", resetKey: String(codeAttempt) },
        ref: codeField,
      }),
  });

  const issueAlert = Alert(h, {
    tone: "danger",
    live: true,
    message: showIssue && error !== codeRule ? error : undefined,
  });

  const approve = Button(h, {
    label: "Approve",
    accessibleLabel: "Approve display",
    type: "submit",
    disabled: disabled || !valid,
    pending: phase === "writing",
  });

  return Stack(h, {
    element: h.form
      .key("approval")
      .attr("method", "post")
      .on("submit", ({ fields }) =>
        Message.SubmittedApproval({ code: Redacted.make(fields["code"] ?? "") }),
      ),
    children: [
      Heading(h, { level: 3, size: "subtitle", children: ["Approve a display"] }),
      name,
      code,
      issueAlert,
      Row(h, { justify: "end", children: [approve] }),
    ],
  });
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

  const nameField = Field(h, {
    key: "name",
    label: "Display name",
    disabled,
    error: isName(name.trim()) ? undefined : nameRule,
    control: (field) =>
      Input(h, { field, value: name, onInput: (value) => Message.ChangedName({ name: value }) }),
  });

  const launchField = Field(h, {
    key: "launch",
    label: "Open from home",
    disabled,
    kind: "group",
    control: (field) =>
      Chips(h, {
        field,
        value: preferences.launch,
        options: DisplayLaunch.literals.map((value) => ({ value, label: launches[value] })),
        onSelect: (launch) => change({ launch }),
      }),
  });

  const layoutField = Field(h, {
    key: "density",
    label: "Home layout",
    disabled,
    kind: "group",
    control: (field) =>
      Chips(h, {
        field,
        value: preferences.density,
        options: DisplayDensity.literals.map((value) => ({ value, label: layouts[value] })),
        onSelect: (density) => change({ density }),
      }),
  });

  const idleField = Field(h, {
    key: "idle",
    label: "Return to Today when idle in wall mode",
    disabled,
    kind: "checkbox",
    control: (field) =>
      Checkbox(h, {
        field,
        checked: preferences.wallIdleReturn,
        onToggle: (wallIdleReturn) => change({ wallIdleReturn }),
      }),
  });

  const cancel = Button(h, {
    label: "Cancel",
    disabled: busy(model),
    onPress: Message.CanceledChange(),
  });

  const save = Button(h, {
    key: "edit",
    label: "Save",
    accessibleLabel: "Save display",
    type: "submit",
    disabled: editPayload(model) === null,
    pending: model.phase === "writing",
  });

  const confirm = Button(h, {
    key: "unlink",
    label: "Confirm unlink",
    variant: "danger",
    disabled,
    pending: model.phase === "writing",
    onPress: Message.ConfirmedUnlink(),
  });

  const issueAlert = Alert(h, { tone: "danger", live: true, message: issue ?? undefined });

  return Stack(h, {
    element: h.form.key(original.linkId).on("submit", Message.SubmittedEdit()),
    gap: "small",
    children: [
      Text(h, {
        element: h.h3.ref(editorHeading).attr("tabindex", "-1"),
        strong: true,
        children: [
          `${editing ? "Edit" : "Unlink"} ${displayLabel(original, model.displays)}${editing ? "" : "?"}`,
        ],
      }),
      issueAlert,
      editing
        ? [
            nameField,
            Grid(h, { minColumn: "wide", gap: "small", children: [launchField, layoutField] }),
            idleField,
          ]
        : Text(h, {
            tone: "muted",
            children: [
              "This removes remote management. The display keeps its settings. To link it again, approve a new code.",
            ],
          }),
      Row(h, {
        justify: "end",
        gap: "small",
        children: editing ? [cancel, save] : [confirm, cancel],
      }),
    ],
  });
}

const lastSeen = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function DisplayRow(h: H, model: Model, display: NamedDisplay) {
  const { linkId, preferences } = display;
  const label = displayLabel(display, model.displays);
  const heading = h.id(linkId);

  const disabled = model.phase !== "ready" || model.draft !== null;

  const edit = Button(h, {
    iconOnly: true,
    icon: pencil,
    label: `Edit ${label}`,
    ref: rowButton.at("edit").at(linkId),
    disabled,
    onPress: Message.SelectedDisplay({ action: "edit", linkId }),
  });

  const unlink = Button(h, {
    label: "Unlink",
    accessibleLabel: `Unlink ${label}`,
    variant: "danger",
    ref: rowButton.at("unlink").at(linkId),
    disabled,
    onPress: Message.SelectedDisplay({ action: "unlink", linkId }),
  });

  return Stack(h, {
    element: h.article.key(linkId).attr("aria-labelledby", heading),
    gap: "small",
    children: [
      Separator(h),
      Text(h, { element: h.h4.id(heading), strong: true, children: [label] }),
      Text(h, {
        tone: "muted",
        children: [`Last seen around ${lastSeen.format(display.lastSeen)}`],
      }),
      Text(h, {
        tone: "muted",
        children: [
          `${launches[preferences.launch]} · ${layouts[preferences.density]} · Idle return ${preferences.wallIdleReturn ? "on" : "off"}`,
        ],
      }),
      Row(h, { justify: "end", gap: "small", children: [edit, unlink] }),
    ],
  });
}
