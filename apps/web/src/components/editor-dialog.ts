import { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";

export const EditorDialogHeading = Html.ref("EditorDialogHeading", "h2");

/** Orchard modal layout for an editor or a read-only detail view. */
export function EditorDialog<M>(
  h: Html.H<M>,
  options: {
    readonly id: string;
    readonly title: string;
    readonly triggerId: string | undefined;
    readonly open: boolean;
    readonly focusHeading: boolean;
    readonly density: "wall" | undefined;
    readonly panelClass: string;
    readonly onClose: () => M;
    readonly content: (
      close: (label: string, disabled?: boolean) => View.Content<M>,
    ) => View.Content<M>;
  },
) {
  const { id, title, triggerId, open, density, panelClass, onClose, content } = options;

  return Dialog(h, {
    props: { open, id, triggerId, disablePointerDismissal: true },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: onClose,
      Settled: () => undefined,
    },
    view: (dialog) => {
      const heading = h.h2.ref(EditorDialogHeading).attr("tabindex", "-1");

      return open
        ? (dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("editor-backdrop")),
            dialog.viewport(h.div.class("editor-viewport")).children(
              dialog
                .popup(h.div.class(`editor-panel ${panelClass}`).attr("data-density", density))
                .children(
                  dialog
                    .title(options.focusHeading ? dialog.initialFocus(heading) : heading)
                    .children(title),
                  content((label, disabled = false) =>
                    dialog
                      .close(
                        h.button.class("editor-button").attr("type", "button").disabled(disabled),
                      )
                      .children(label),
                  ),
                ),
            ),
          ) ?? View.text(""))
        : View.text("");
    },
  });
}
