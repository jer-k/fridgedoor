import { ConfirmDialog } from "#components/ui/confirm-dialog";
import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * Puts focus back where it was once the question is put away. Pressing an
 * editor's close button, or swiping it with a mouse, moves focus to that button
 * or to the sheet itself before the question opens, and the question returns it
 * there. This remembers the last control focused after the editor's heading.
 */
export const ReturnToEditing = Mount.make(
  "ReturnToEditing",
  { args: { asking: Schema.Boolean } },
  (marker: HTMLElement, _, changes) => {
    const page = marker.ownerDocument;
    const editor = marker.closest("[role=dialog]");
    const content = marker.parentElement;
    let last: HTMLElement | null = null;
    let asked = false;

    const above = (element: Element) =>
      content !== null &&
      (content.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;

    const remember = (element: EventTarget | null) => {
      if (!(element instanceof HTMLElement) || editor?.contains(element) !== true) return;

      if (above(element) || element.closest("[role=alertdialog]") !== null) return;

      last = element;
    };

    const listen = (event: Event) => remember(event.target);

    const goBack = () => {
      const active = page.activeElement;

      if (editor?.hasAttribute("data-open") !== true) return;

      if (active !== null && !above(active)) return;

      if (last?.isConnected === true) last.focus({ preventScroll: true });
    };

    const follow = Stream.runForEach(changes, ({ asking }) =>
      Effect.sync(() => {
        if (asked && !asking) {
          page.defaultView?.requestAnimationFrame(() =>
            page.defaultView?.requestAnimationFrame(goBack),
          );
        }

        asked = asking;
      }),
    );

    return Effect.acquireRelease(
      Effect.sync(() => {
        remember(page.activeElement);
        editor?.addEventListener("focusin", listen);
      }),
      () => Effect.sync(() => editor?.removeEventListener("focusin", listen)),
    ).pipe(Effect.andThen(follow), Effect.as(Component.noop));
  },
);

/**
 * Asks before an editor with changes closes by accident. Draw it among the
 * children of the editor's `Sheet` or `Dialog`, in every state of the editor.
 * The editor decides what counts as a change and when to ask. Its "Cancel"
 * button closes it without asking.
 */
export function DiscardQuestion<M>(
  h: Html.H<M>,
  options: {
    readonly open: boolean;
    readonly onKeep: NoInfer<M>;
    readonly onDiscard: NoInfer<M>;
    /**
     * Set when the last save couldn't be confirmed, so closing gives up the
     * retry. Keep it unchanged while the question closes.
     */
    readonly unconfirmed?: boolean;
  },
) {
  const question = ConfirmDialog(h, {
    id: h.id("discard-changes"),
    open: options.open,
    title: options.unconfirmed ? "Close without retrying?" : "Discard your changes?",
    message: options.unconfirmed
      ? "Your changes may already be saved. You won’t be able to retry after closing."
      : "You’ll lose what you changed.",
    cancelLabel: "Keep editing",
    confirm: {
      label: options.unconfirmed ? "Close anyway" : "Discard",
      onPress: options.onDiscard,
    },
    onCancel: options.onKeep,
  });

  return h.div
    .key("discard-question")
    .class("contents")
    .onMount(ReturnToEditing({ asking: options.open }))
    .children(question);
}
