import { Effect, Stream } from "effect";
import { Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { AlertDialog, type DialogInteraction } from "effect/ui/kit";
import { Alert } from "./alert.ts";
import { Button } from "./button.ts";
import type { DialogPart } from "./dialog.ts";
import { DialogPanel, dialogPopup } from "./internal/dialog-panel.ts";
import "./confirm-dialog.css";

/** Focuses the first of these that takes it, and tidies up once focus moves on. */
const focusFirstOf = (elements: ReadonlyArray<HTMLElement>) => {
  for (const element of elements) {
    if (!element.isConnected) continue;

    const borrowed = !element.hasAttribute("tabindex");

    const giveBack = () => {
      element.removeAttribute("data-confirm-dialog-return");

      if (borrowed) element.removeAttribute("tabindex");
    };

    if (borrowed) element.setAttribute("tabindex", "-1");

    element.setAttribute("data-confirm-dialog-return", "");

    element.focus();

    if (element.ownerDocument.activeElement === element) {
      element.addEventListener("blur", giveBack, { once: true });

      return;
    }

    giveBack();
  }
};

/**
 * The kit leaves focus on `body` when the trigger is gone, as when the action
 * deleted its row. This then focuses the nearest thing that held the dialog and
 * is still on the page. It waits for the kit's own return, which takes a frame.
 */
const KeepFocus = Mount.makeStream("ConfirmDialogKeepFocus", { args: {} }, (node: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const holders: Array<HTMLElement> = [];
        const { body } = node.ownerDocument;

        for (let at = node.parentElement; at !== null && at !== body; at = at.parentElement) {
          holders.push(at);
        }

        return holders;
      }),
      (holders) =>
        Effect.sync(() => {
          const page = node.ownerDocument;

          page.defaultView?.requestAnimationFrame(() =>
            page.defaultView?.requestAnimationFrame(() => {
              if (page.activeElement === null || page.activeElement === page.body) {
                focusFirstOf(holders);
              }
            }),
          );
        }),
    ),
  ),
);

/**
 * What a confirm dialog asks and does. It takes no content of its own, no
 * third button, and no classes or styles.
 */
export type ConfirmDialogOptions<M, RT> = {
  /**
   * Pairs with a kit `DialogTrigger` drawn elsewhere, as its `popupId`. Two
   * dialogs drawn by one component, nested ones included, each need their own.
   */
  readonly id?: string | undefined;
  /** Whether the dialog shows. The caller owns it. */
  readonly open: boolean;
  /** The question, such as "Delete this recipe?". */
  readonly title: string;
  /** What will happen, in plain words. It is read out with the question. */
  readonly message: string;
  /** The button that does it. */
  readonly confirm: {
    /** Names the action, such as "Delete recipe". Never "OK" or "Yes". */
    readonly label: string;
    readonly onPress: NoInfer<M>;
    /** Defaults to `danger`. Use `primary` when nothing is lost. */
    readonly tone?: "danger" | "primary" | undefined;
  };
  /** Defaults to "Cancel". */
  readonly cancelLabel?: string | undefined;
  /** Sent for Cancel, Escape and Android back. An outside press sends nothing. */
  readonly onCancel: NoInfer<M>;
  /**
   * Set while the work runs. The confirm button shows a spinner and sends no
   * second press, and the dialog can't be cancelled.
   */
  readonly pending?: boolean | undefined;
  /**
   * Why the action failed, so the person can try again or cancel. It is read
   * out when it appears, and hidden while `pending`.
   */
  readonly error?: string | undefined;
  /** The `id` of the trigger drawn elsewhere that the dialog is open for. */
  readonly triggerId?: string | null | undefined;
  /** How a trigger drawn elsewhere was pressed. */
  readonly openMethod?: DialogInteraction | null | undefined;
} & (
  | {
      /** Draws the button that opens the dialog. */
      readonly trigger: (part: DialogPart<M>) => View.Element<M, RT>;
      readonly onOpen: NoInfer<M>;
    }
  | { readonly trigger?: never; readonly onOpen?: never }
);

/**
 * A short question before something that can't be undone, such as deleting a
 * recipe. Use `Dialog` for anything with a form or something to read.
 *
 * Focus starts on Cancel, so a stray Enter destroys nothing. It can open on
 * top of a `Dialog`, and Escape then closes only the question.
 *
 * Keep `title`, `message` and `confirm` unchanged in the update that closes
 * it, or the closing panel shows the change.
 *
 * Focus goes back to the trigger. When the action deleted it, focus goes to
 * something focused earlier, or else to the nearest surrounding element, such
 * as the list the row was in. A caller with a better place moves it there.
 */
export const ConfirmDialog = <M, RT = never>(
  h: Html.H<M>,
  options: ConfirmDialogOptions<M, RT>,
): View.Node<M, RT> => {
  const { confirm, error, id, message, onCancel, onOpen, trigger } = options;
  const pending = options.pending === true;
  const key = id ?? "confirm-dialog";

  return AlertDialog(h, {
    key,
    props: {
      id,
      open: options.open,
      triggerId: options.triggerId,
      openMethod: options.openMethod,
      forceRenderBackdrop: true,
    },
    onEmit: {
      RequestedOpen: () => onOpen,
      RequestedClose: () => (pending ? undefined : onCancel),
      Settled: () => undefined,
    },
    view: (parts) =>
      h.div.class("contents").children(
        trigger?.(parts.trigger),
        DialogPanel(
          h,
          {
            ...parts,
            title: (element) => parts.title(element.attr("dir", "auto")),
            popup: (element) =>
              parts.popup(element.attr("class", `${dialogPopup} fd-confirm-dialog`)),
          },
          {
            key,
            title: options.title,
            children: [
              parts
                .description(h.p.class("m-0 text-muted wrap-anywhere").onMount(KeepFocus()))
                .attr("dir", "auto")
                .children(message),
              Alert(h, { tone: "danger", live: true, message: pending ? undefined : error }),
            ],
            actions: [
              Button(h, {
                key: "cancel",
                label: options.cancelLabel ?? "Cancel",
                disabled: pending,
                part: (element) => parts.initialFocus(parts.close(element)),
              }),
              Button(h, {
                key: "confirm",
                label: confirm.label,
                variant: confirm.tone ?? "danger",
                onPress: confirm.onPress,
                pending,
              }),
            ],
          },
        ),
      ),
  });
};
