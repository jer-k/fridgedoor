import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Dialog as KitDialog, type ButtonElement, type DialogInteraction } from "effect/ui/kit";
import {
  DialogPanel,
  InitialDialogFocus,
  keepWhileClosing,
  type DialogDescription,
} from "./internal/dialog-panel.ts";

/**
 * Turns a `Button` into the dialog's opener or a way out of it, as in
 * `Button(h, { label: "Cancel", part: close })`.
 */
export type DialogPart<M> = (element: ButtonElement<M>) => ButtonElement<M>;

/**
 * What a dialog shows and does. There is no way to add classes or styles:
 * the panel is centered on wide screens and a bottom sheet on phones.
 */
export type DialogOptions<M, RC, RA, RT> = {
  /**
   * Pairs with a kit `DialogTrigger` drawn elsewhere, as its `popupId`. Two
   * dialogs drawn by one component, nested ones included, each need their own.
   */
  readonly id?: string | undefined;
  /** Whether the dialog shows. The caller owns it, and may refuse a close. */
  readonly open: boolean;
  readonly title: string;
  /** Focus the heading after a step changes without changing initial focus or Tab order. */
  readonly titleRef?: Parameters<Html.H<M>["h2"]["ref"]>[0] | undefined;
  /** Announced with the title, then scrolls with the body. Use { strong: name } for names. */
  readonly description?: DialogDescription | undefined;
  /** Sent for Escape, an outside press, Android back and close buttons. */
  readonly onClose: NoInfer<M>;
  /** Sent when the form is submitted, with Enter or a submit button. */
  readonly onSubmit?: NoInfer<M> | undefined;
  readonly children: ReadonlyArray<View.Input<M, RC>>;
  /**
   * The buttons at the bottom, which stay there except on a very short screen.
   * Use `close` on at least one of them. To focus a particular action even on
   * touch, use `part: (button) => initialFocus(close(button))` on it.
   */
  readonly actions: (
    close: DialogPart<M>,
    initialFocus: DialogPart<M>,
  ) => ReadonlyArray<View.Input<M, RA>>;
  /** The `id` of the trigger drawn elsewhere that the dialog is open for. */
  readonly triggerId?: string | null | undefined;
  /** How a trigger drawn elsewhere was pressed, so touch opens no keyboard. */
  readonly openMethod?: DialogInteraction | null | undefined;
  /** For editors, where a stray press must not close the dialog. */
  readonly keepOpenOnOutsidePress?: boolean | undefined;
  /** For read-only views: initial focus goes to the title, not the first control. */
  readonly focusTitle?: boolean | undefined;
} & (
  | {
      /** Draws the button that opens the dialog. */
      readonly trigger: (part: DialogPart<M>) => View.Element<M, RT>;
      readonly onOpen: NoInfer<M>;
    }
  | { readonly trigger?: never; readonly onOpen?: never }
);

/**
 * A modal for one focused task, such as adding a dinner or reading an event.
 * The title and actions stay in place while the content scrolls above an
 * on-screen keyboard, except on a very short screen, where the actions scroll
 * with the content. A focused field's hint and error stay in view with it while
 * the keyboard is up or the field is invalid.
 */
export const Dialog = <M, RC = never, RA = never, RT = never>(
  h: Html.H<M>,
  options: DialogOptions<M, RC, RA, RT>,
): View.Node<M, RC | RA | RT> => {
  const { id, onClose, onOpen, trigger } = options;

  const keep = keepWhileClosing(h, `dialog:${id ?? ""}`);

  return KitDialog(h, {
    key: id,
    props: {
      id,
      open: options.open,
      triggerId: options.triggerId,
      openMethod: options.openMethod,
      disablePointerDismissal: options.keepOpenOnOutsidePress,
      forceRenderBackdrop: true,
    },
    onEmit: {
      RequestedOpen: () => onOpen,
      RequestedClose: () => onClose,
      Settled: () => undefined,
    },
    view: (parts) => {
      const onPage = parts.portal(h.div) !== undefined;
      const shown = keep(options, options.open, onPage, parts.nestedDialogs > 0);

      const initialFocus: DialogPart<M> = (button) =>
        parts.open ? parts.initialFocus(button.onMount(InitialDialogFocus())) : button;

      return h.div.class("contents").children(
        trigger?.(parts.trigger),
        DialogPanel(h, parts, {
          key: id,
          title: shown.title,
          titleRef: shown.titleRef,
          description: shown.description,
          focusTitle: parts.open && shown.focusTitle,
          onSubmit: shown.onSubmit,
          actionsScrollWhenShort: true,
          children: shown.children,
          actions: shown.actions(parts.close, initialFocus),
        }),
      );
    },
  });
};
