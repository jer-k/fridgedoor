import { Effect, Stream } from "effect";
import { Mount, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Popover as KitPopover, Positioning, type ButtonElement } from "effect/ui/kit";
import { rescuePopupFocus } from "./internal/popup-focus.ts";
import {
  popupPositioner,
  popupRoot,
  popupSpacing,
  popupSurface,
  trackPopupInput,
} from "./internal/popup-look.ts";
import "./popover.css";

/**
 * Turns a `Button` or `IconButton` into the popover's trigger, as in
 * `Button(h, { label: "Who's shown", part })`.
 */
export type PopoverPart<M> = (element: ButtonElement<M>) => ButtonElement<M>;

/**
 * What a popover shows and does. There is no way to add classes or styles, and
 * no hover opening, arrow, modal mode, close button or footer.
 */
export type PopoverOptions<M, RC, RT> = {
  /** Unique on the page and stable across renders, since lists draw many popovers. */
  readonly id: string;
  /**
   * Whether the popover shows. The caller owns it. Keep `title` and `children`
   * as they are in the update that closes it, or the closing panel shows the
   * change.
   */
  readonly open: boolean;
  readonly onOpen: NoInfer<M>;
  /** Sent for Escape, Tab out of it, an outside press and the trigger. */
  readonly onClose: NoInfer<M>;
  /** Draws the button that opens the popover. */
  readonly trigger: (part: PopoverPart<M>) => View.Element<M, RT>;
  /** Shown at the top of the panel, and names it. */
  readonly title: string;
  /** What there is to read or set, stacked in one column. */
  readonly children: ReadonlyArray<View.Input<M, RC>>;
  /** The edge of the trigger the popover lines up with, `"start"` by default. */
  readonly align?: "start" | "end" | undefined;
};

const surface = `fd-popover flex w-max flex-col rounded-card text-start font-normal focus-visible:outline-solid focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus ${popupSurface}`;

/**
 * Makes a keyboard-driven popover instant, and keeps focus on the page when its
 * row is removed. Exported so scene tests can acknowledge it.
 */
export const TrackPopoverRoot = Mount.makeStream("TrackPopoverRoot", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => [
        trackPopupInput(root),
        rescuePopupFocus(root, "[data-popover-root] > [data-dialog-trigger]"),
      ]),
      (cleanups) => Effect.sync(() => cleanups.forEach((cleanup) => cleanup())),
    ),
  ),
);

/**
 * A small panel beside a button, with something to read or a few controls that
 * apply at once, such as "Who's shown" with a box for each person. The page
 * behind stays usable. For a list of actions use a `Menu`, to pick one value a
 * Select, and for a form to save or a decision to make a `Dialog` or `Sheet`.
 */
export const Popover = <M, RC = never, RT = never>(
  h: Html.H<M>,
  options: PopoverOptions<M, RC, RT>,
): View.Node<M, RC | RT> => {
  const { children, id, onClose, onOpen, title, trigger } = options;

  return KitPopover(h, {
    key: id,
    props: {
      id,
      open: options.open,
      align: options.align ?? "start",
      collisionAvoidance: Positioning.dropdownCollisionAvoidance,
      ...popupSpacing,
    },
    onEmit: {
      RequestedOpen: () => onOpen,
      RequestedClose: () => onClose,
      Settled: () => undefined,
    },
    view: (popover) =>
      h.div
        .key(id)
        .class(popupRoot)
        .attr("data-popover-root", "")
        .onMount(TrackPopoverRoot())
        .children(
          trigger((element) => popover.trigger({ element })),
          popover
            .portal(h.div)
            ?.children(
              popover
                .positioner(h.div.class(`${popupPositioner} data-closed:pointer-events-none`))
                .children(
                  popover
                    .popup(h.div.class(surface))
                    .children(
                      popover
                        .title(
                          h.h2.class(
                            "fd-popover-title m-0 shrink-0 bg-surface px-4 pt-4 pb-1.5 text-body font-semibold wrap-anywhere",
                          ),
                        )
                        .attr("dir", "auto")
                        .children(title),
                      h.div
                        .class(
                          "grid min-w-0 shrink-0 grid-cols-1 content-start gap-3 px-4 pt-1.5 pb-4 wrap-break-word",
                        )
                        .children(...children),
                    ),
                ),
            ),
        ),
  });
};
