import { DiscardQuestion } from "#components/discard-question";
import { DragArea, DragAreaEvents, reorder } from "#components/drag-area";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { Dialog } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { HiddenText } from "#components/ui/hidden-text";
import { IconButton } from "#components/ui/icon-button";
import { chevronDown } from "#components/ui/icons/chevron-down";
import { chevronUp } from "#components/ui/icons/chevron-up";
import { gripVertical } from "#components/ui/icons/grip-vertical";
import { Row } from "#components/ui/row";
import { SegmentedControl } from "#components/ui/segmented-control";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { GetTodayLayout } from "#queries/get-today-layout";
import { readWaiting } from "#queries/retry-failed-read";
import {
  DisplayId,
  TodayLayout,
  TodayLayoutWrite,
  TodayWidgetId,
  TodayWidgetSize,
  TodayWidgets,
  defaultTodayWidgets,
} from "@fridgedoor/domain/displays";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DisplayClient, DisplayReadFailed } from "./display-preferences.ts";
import "./today-layout-editor.css";

const labels: Readonly<Record<typeof TodayWidgetId.Type, string>> = {
  weather: "Weather",
  "kitchen-timers": "Kitchen timers",
  "up-next": "Up next",
  departure: "Departure",
  tonight: "Tonight’s dinner",
  countdown: "Countdown",
  agenda: "Agenda",
  chores: "Chores",
  announcements: "Announcements",
  "rewards-progress": "Rewards progress",
};

const isWidgetId = Schema.is(TodayWidgetId);

const Issue = Schema.Literals(["conflict", "unconfirmed"]);

const Message = UiSchema.TaggedEnum({
  OpenedEditor: {},
  ClosedEditor: {},
  DiscardedAndClosedEditor: {},
  ClickedKeepEditing: {},
  ClickedDiscard: {},
  ToggledWidget: { id: TodayWidgetId },
  PickedSize: { id: TodayWidgetId, size: TodayWidgetSize },
  MovedWidget: { id: TodayWidgetId, step: Schema.Literals([-1, 1]) },
  DroppedWidget: {
    item: Schema.String,
    zone: Schema.String,
    placement: DragAreaEvents.cases.Dropped.fields.placement,
  },
  ClickedRestoreDefaults: {},
  ClickedUseSaved: {},
  ClickedKeepDraft: { version: TodayLayout.fields.version },
  ClickedRetry: {},
  ClickedSave: {},
  SavedLayout: {},
  FailedSave: { issue: Issue },
});

export { Message as TodayLayoutEditorMessage };

const RefreshLayout = Command.make("display/RetryTodayLayout", {}, () =>
  GetTodayLayout.invalidate(),
);

export class SaveTodayLayout extends Command.Service<SaveTodayLayout>()("display/SaveTodayLayout", {
  args: { id: DisplayId, payload: TodayLayoutWrite },
  success: TodayLayout,
  error: Issue,
  invalidates: () => [GetTodayLayout],
  writes: (layout) => [GetTodayLayout.set({}, layout)],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DisplayClient,
      (client) =>
        ({ id, payload }) =>
          client
            .saveTodayLayout(id, payload)
            .pipe(
              Effect.mapError((error) =>
                Predicate.isTagged("Conflict")(error)
                  ? ("conflict" as const)
                  : ("unconfirmed" as const),
              ),
            ),
    ),
  );
}

const Draft = Schema.Struct({
  id: DisplayId,
  ...TodayLayoutWrite.fields,
});

type Widgets = typeof TodayLayout.Type.widgets;

const sameWidgets = Schema.toEquivalence(TodayWidgets);

const sameRevision = (draft: typeof Draft.Type, saved: typeof TodayLayout.Type) =>
  draft.id === saved.id && draft.version === saved.version;

/**
 * Whether closing would lose a change. A draft that was changed and changed
 * back has nothing to lose. One made for another display, or whose saved layout
 * can't be read, counts as changed.
 */
function hasChanges(draft: typeof Draft.Type | null, saved: typeof TodayLayout.Type | null) {
  if (draft === null) return false;

  if (saved === null || saved.id !== draft.id) return true;

  return draft.widgets === null ? saved.customized : !sameWidgets(draft.widgets, saved.widgets);
}

function requiresReset(
  issue: typeof Issue.Type | null,
  draft: typeof Draft.Type | null,
  layout: typeof TodayLayout.Type | null,
) {
  return (
    issue === "conflict" &&
    draft !== null &&
    layout !== null &&
    layout.version > 0 &&
    !layout.customized &&
    sameRevision(draft, layout)
  );
}

function editWidgets(
  draft: typeof Draft.Type | null,
  saved: typeof TodayLayout.Type | null,
  edit: (widgets: Widgets) => Widgets | null,
) {
  const base = draft ?? saved;

  if (base === null) return null;

  const widgets = edit(base.widgets ?? defaultTodayWidgets);

  return widgets === null ? null : { id: base.id, version: base.version, widgets };
}

function moveWidget(
  widgets: Widgets,
  drop: Omit<typeof DragAreaEvents.cases.Dropped.Type, "_tag">,
) {
  const ids = widgets.map(({ id }) => id);
  const ordered = reorder(ids, drop);

  return ordered === ids
    ? null
    : ordered.flatMap((id) => widgets.filter((widget) => widget.id === id));
}

export const TodayLayoutEditorNoDeps = Html.component({
  name: "TodayLayoutEditor",
  props: Schema.Struct({
    layout: AsyncResult.Schema({ success: TodayLayout, error: DisplayReadFailed }),
    triggerId: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    draft: Schema.NullOr(Draft),
    saving: Schema.Boolean,
    saved: Schema.Boolean,
    issue: Schema.NullOr(Issue),
    moved: Schema.NullOr(TodayWidgetId),
    asking: Schema.Boolean,
  }),
  message: Message,
  restore: false,
}).make({
  init: () => ({
    open: false,
    draft: null,
    saving: false,
    saved: false,
    issue: null,
    moved: null,
    asking: false,
  }),
  update: {
    OpenedEditor: ($) => $.evolve({ open: true }),
    ClosedEditor: ($) => {
      const { draft, saving } = $.model;

      if (saving) return $.model;

      return hasChanges(draft, Option.getOrNull(AsyncResult.value($.props.layout)))
        ? $.evolve({ asking: true })
        : $.evolve({ open: false, draft: null, issue: null, saved: false });
    },
    DiscardedAndClosedEditor: ($) =>
      $.model.saving ? $.model : $.evolve({ open: false, draft: null, issue: null, saved: false }),
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    ClickedDiscard: ($) =>
      $.evolve({ open: false, draft: null, issue: null, saved: false, asking: false }),
    ToggledWidget: ($, { id }) => {
      if ($.model.saving) return $.model;

      const draft = editWidgets(
        $.model.draft,
        Option.getOrNull(AsyncResult.value($.props.layout)),
        (widgets) =>
          widgets.map((widget) =>
            widget.id === id ? { ...widget, visible: !widget.visible } : widget,
          ),
      );

      return draft === null ? $.model : $.evolve({ draft, saved: false, moved: null });
    },
    PickedSize: ($, { id, size }) => {
      if ($.model.saving) return $.model;

      const draft = editWidgets(
        $.model.draft,
        Option.getOrNull(AsyncResult.value($.props.layout)),
        (widgets) => widgets.map((widget) => (widget.id === id ? { ...widget, size } : widget)),
      );

      return draft === null ? $.model : $.evolve({ draft, saved: false, moved: null });
    },
    MovedWidget: ($, { id, step }) => {
      if ($.model.saving) return $.model;

      const draft = editWidgets(
        $.model.draft,
        Option.getOrNull(AsyncResult.value($.props.layout)),
        (widgets) => {
          const from = widgets.findIndex((widget) => widget.id === id);
          const target = widgets[from + step];

          return from < 0 || target === undefined
            ? null
            : moveWidget(
                widgets,
                DragAreaEvents.Dropped({
                  item: id,
                  zone: target.id,
                  placement: step < 0 ? "before" : "after",
                }),
              );
        },
      );

      return draft === null ? $.model : $.evolve({ draft, saved: false, moved: id });
    },
    DroppedWidget: ($, drop) => {
      if ($.model.saving) return $.model;

      const draft = editWidgets(
        $.model.draft,
        Option.getOrNull(AsyncResult.value($.props.layout)),
        (widgets) => moveWidget(widgets, drop),
      );

      return draft === null ? $.model : $.evolve({ draft, saved: false, moved: null });
    },
    ClickedRestoreDefaults: ($) => {
      const { draft, saving } = $.model;
      const result = $.props.layout;

      if (saving || !AsyncResult.isSuccess(result) || result.waiting) return $.model;

      const layout = result.value;

      if (draft === null ? !layout.customized : draft.widgets === null) return $.model;

      const { id, version } = draft ?? layout;

      return $.evolve({ draft: { id, version, widgets: null }, saved: false, moved: null });
    },
    ClickedUseSaved: ($) =>
      $.model.saving ? $.model : $.evolve({ draft: null, issue: null, saved: false }),
    ClickedKeepDraft: ($, { version }) => {
      const { draft, issue, saving } = $.model;
      const layout = $.props.layout;

      return saving ||
        draft === null ||
        !AsyncResult.isSuccess(layout) ||
        layout.waiting ||
        version !== layout.value.version ||
        draft.id !== layout.value.id ||
        requiresReset(issue, draft, layout.value)
        ? $.model
        : $.evolve({ draft: { ...draft, version: layout.value.version }, issue: null });
    },
    ClickedRetry: ($) => $.run(RefreshLayout.make().pipe(Command.asNoop)),
    ClickedSave: ($) => {
      const { draft, saving, issue } = $.model;
      const layout = $.props.layout;

      if (
        draft === null ||
        saving ||
        !AsyncResult.isSuccess(layout) ||
        !sameRevision(draft, layout.value) ||
        (issue === "conflict" &&
          !(draft.widgets === null && requiresReset(issue, draft, layout.value)))
      )
        return $.model;

      const { id, ...payload } = draft;

      return $.evolve({ saving: true, issue: null }).run(
        SaveTodayLayout.make({ id, payload }).pipe(
          Command.match({
            onSuccess: () => Message.SavedLayout(),
            onFailure: (issue) => Message.FailedSave({ issue }),
          }),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    SavedLayout: ($) =>
      $.evolve({ saving: false, draft: null, saved: true, issue: null, asking: false }),
    FailedSave: ($, { issue }) => $.evolve({ saving: false, issue }),
  },
  subscriptions: ({ model: { draft, issue }, props: { layout } }) => [
    issue === "unconfirmed" &&
      draft !== null &&
      AsyncResult.isSuccess(layout) &&
      layout.value.id === draft.id &&
      layout.value.version >= draft.version &&
      (draft.widgets === null
        ? !layout.value.customized && layout.value.version > draft.version
        : layout.value.customized && sameWidgets(draft.widgets, layout.value.widgets)) &&
      Subscription.make("confirmed-layout", Stream.succeed(Message.SavedLayout())),
  ],
  view: (h, { open, draft, saving, saved, issue, moved, asking }) => {
    const result = h.props.layout;
    const layout = Option.getOrNull(AsyncResult.value(result));
    const widgets = draft === null ? layout?.widgets : (draft.widgets ?? defaultTodayWidgets);
    const ready = AsyncResult.isSuccess(result) && !result.waiting;
    const differentDisplay = draft !== null && layout !== null && draft.id !== layout.id;

    const resetRequired = requiresReset(issue, draft, layout);

    const conflict =
      !resetRequired &&
      (issue === "conflict" || (draft !== null && layout !== null && !sameRevision(draft, layout)));

    const movedIndex = moved === null ? -1 : (widgets?.findIndex(({ id }) => id === moved) ?? -1);

    /** The row and the active Save button already show an unsaved change. */
    const quiet = !saving && !saved && draft !== null && draft.widgets !== null;

    const canSave =
      draft !== null &&
      AsyncResult.isSuccess(result) &&
      !saving &&
      !conflict &&
      (!resetRequired || (draft.widgets === null && ready));

    const canReset = ready && (draft === null ? result.value.customized : draft.widgets !== null);
    const locked = saving || resetRequired;

    const list =
      widgets &&
      DragArea(h, {
        props: { labels, pressDelay: 180, disabled: locked },
        onEmit: {
          Dropped: ({ item, zone, placement }) => Message.DroppedWidget({ item, zone, placement }),
          PutBack: () => undefined,
        },
        view: (drag) =>
          drag.root(h.div).children(
            Stack(h, {
              element: h.ol.attrs({ role: "list", "aria-label": "Widget order" }),
              gap: "small",
              children: widgets.map(({ id, size, visible }, index) => {
                const label = labels[id];

                const move = (step: -1 | 1) =>
                  IconButton(h, {
                    icon: step < 0 ? chevronUp : chevronDown,
                    label: `Move ${label} ${step < 0 ? "up" : "down"}`,
                    keepFocusWhenDisabled: true,
                    disabled: locked || widgets[index + step] === undefined,
                    onPress: Message.MovedWidget({ id, step }),
                  });

                return drag
                  .zone(
                    drag.item(h.li.key(id).class("today-layout-row"), id, { handle: true }),
                    id,
                    "vertical",
                  )
                  .children(
                    Stack(h, {
                      gap: "xsmall",
                      children: [
                        Field(h, {
                          key: `show-${id}`,
                          kind: "checkbox",
                          label: `Show ${label}`,
                          disabled: locked,
                          control: (field) =>
                            Checkbox(h, {
                              field,
                              key: id,
                              checked: visible,
                              onToggle: () => Message.ToggledWidget({ id }),
                            }),
                        }),
                        Row(h, {
                          justify: "between",
                          gap: "small",
                          children: [
                            Row(h, {
                              gap: "xsmall",
                              children: [
                                IconButton(h, {
                                  icon: gripVertical,
                                  label: `Drag ${label}`,
                                  disabled: locked,
                                  variant: "quiet",
                                  part: (button) => drag.handle(button, id),
                                }),
                                move(-1),
                                move(1),
                              ],
                            }),
                            SegmentedControl(h, {
                              key: `width-${id}`,
                              label: `${label} width`,
                              value: size,
                              options: [
                                { label: "Slim", value: "standard", disabled: locked },
                                { label: "Wide", value: "wide", disabled: locked },
                              ],
                              onSelect: (size) => Message.PickedSize({ id, size }),
                            }),
                          ],
                        }),
                      ],
                    }),
                  );
              }),
            }),
            drag.via === "pointer" &&
              isWidgetId(drag.dragging) &&
              drag.preview(h.div.class("today-layout-preview")).children(labels[drag.dragging]),
            drag.announcer(h.div),
            drag.instructions(h.div),
          ),
      });

    const status = saving
      ? "Saving layout…"
      : saved
        ? "Layout saved for this display."
        : draft?.widgets === null
          ? "Default layout ready to save."
          : draft
            ? movedIndex >= 0 && moved !== null
              ? `${labels[moved]} moved to position ${movedIndex + 1} of ${widgets?.length}. Unsaved changes.`
              : "Unsaved changes"
            : null;

    const warning = saving
      ? null
      : resetRequired
        ? draft?.widgets === null
          ? "Save layout to replace the unreadable layout with defaults."
          : "The saved layout couldn’t be read. Choose Restore defaults, then Save layout."
        : conflict
          ? differentDisplay
            ? "This browser is using a different display ID. Your edits belong to the previous display."
            : "The saved layout changed elsewhere."
          : issue === "unconfirmed"
            ? "Couldn’t confirm the save. Your edits are still here."
            : null;

    return h.div.class("today-layout-control").children(
      Dialog(h, {
        open,
        title: "Today layout",
        focusTitle: true,
        keepOpenOnOutsidePress: true,
        onOpen: Message.OpenedEditor(),
        onClose: Message.ClosedEditor(),
        trigger: (part) =>
          Button(h, {
            label: "Customize",
            accessibleLabel: "Customize Today",
            id: h.props.triggerId,
            part,
          }),
        children: [
          h.div.class("today-layout-scroll").children(
            Stack(h, {
              children: [
                Text(h, {
                  tone: "muted",
                  size: "caption",
                  children: [
                    "Saving switches Today to a grid. Drag or use arrows to reorder. Wide uses two columns when they fit.",
                  ],
                }),
                widgets === undefined &&
                  readWaiting(result) &&
                  Text(h, { element: h.p.attr("role", "status"), children: ["Loading layout…"] }),
                AsyncResult.isFailure(result) &&
                  Stack(h, {
                    children: [
                      Text(h, {
                        element: h.p.attr("role", "alert"),
                        tone: "danger",
                        children: ["Couldn’t load this display’s layout."],
                      }),
                      Button(h, {
                        label: "Retry loading layout",
                        disabled: readWaiting(result),
                        onPress: Message.ClickedRetry(),
                      }),
                    ],
                  }),
                list,
                list &&
                  Row(h, {
                    justify: "between",
                    children: [
                      layout &&
                        Text(h, {
                          tone: "muted",
                          size: "caption",
                          children: [layout.customized ? "Custom layout" : "Default layout"],
                        }),
                      Button(h, {
                        label: "Restore defaults",
                        disabled: !canReset || saving,
                        onPress: Message.ClickedRestoreDefaults(),
                      }),
                    ],
                  }),
              ],
            }),
          ),
          h.div
            .class((warning !== null || (!quiet && status !== null)) && "today-layout-feedback")
            .children(
              Stack(h, {
                gap: "small",
                children: [
                  warning &&
                    Text(h, {
                      element: h.p.attr("role", "alert"),
                      tone: "danger",
                      children: [warning],
                    }),
                  conflict &&
                    !saving &&
                    Row(h, {
                      element: h.div.key(String(layout?.version ?? "conflict")),
                      gap: "small",
                      children: [
                        Button(h, {
                          label: "Use saved",
                          accessibleLabel: "Use saved layout",
                          onPress: Message.ClickedUseSaved(),
                        }),
                        !differentDisplay &&
                          layout !== null &&
                          Button(h, {
                            label: "Keep my edits",
                            disabled: !ready,
                            onPress: Message.ClickedKeepDraft({ version: layout.version }),
                          }),
                      ],
                    }),
                  quiet || !status
                    ? HiddenText(h, { element: h.p.attr("role", "status"), children: [status] })
                    : Text(h, {
                        element: h.p.attr("role", "status"),
                        tone: "muted",
                        size: "caption",
                        children: [status],
                      }),
                ],
              }),
            ),
          DiscardQuestion(h, {
            open: asking,
            onKeep: Message.ClickedKeepEditing(),
            onDiscard: Message.ClickedDiscard(),
            unconfirmed: issue === "unconfirmed",
          }),
        ],
        actions: (close) => [
          draft
            ? Button(h, {
                label: "Cancel",
                disabled: saving,
                onPress: Message.DiscardedAndClosedEditor(),
              })
            : Button(h, { label: "Close", part: close }),
          Button(h, {
            label: "Save",
            accessibleLabel: "Save layout",
            disabled: !canSave,
            pending: saving,
            variant: "primary",
            onPress: Message.ClickedSave(),
          }),
        ],
      }),
    );
  },
});

export const TodayLayoutEditor = TodayLayoutEditorNoDeps.pipe(
  Component.provide(SaveTodayLayout.layer.pipe(Layer.provide(DisplayClient.layer))),
);
