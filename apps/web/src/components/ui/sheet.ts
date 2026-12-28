import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  Drawer as KitDrawer,
  Form,
  type ButtonElement,
  type DialogInteraction,
} from "effect/ui/kit";
import { buttonClasses } from "./internal/button-look.ts";
import {
  isInstant,
  keepWhileClosing,
  overlayBackdrop,
  overlaySurface,
  overlayTiming,
  TrackOverlayKeyboard,
  TrackOverlayScroll,
} from "./internal/dialog-panel.ts";
import { Icon } from "./icon.ts";
import { x } from "./icons/x.ts";
import { watchSheet } from "./internal/sheet-gesture.ts";
import "./sheet.css";

const Edge = Schema.Literals(["down", "left", "right"]);

const WatchSheet = Mount.makeStream("WatchSheet", { args: {} }, (node: HTMLElement) =>
  Stream.callback<typeof Edge.Type>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => watchSheet(node, (edge) => Queue.offerUnsafe(queue, edge))),
      (stop) => Effect.sync(stop),
    ),
  ),
);

const FrameMessage = UiSchema.TaggedEnum({ MovedSheet: { edge: Edge } });

const SheetFrame = Html.component({
  name: "SheetFrame",
  model: Schema.Struct({ edge: Edge }),
  message: FrameMessage,
  restore: false,
}).make({
  init: () => ({ edge: "down" }),
  update: { MovedSheet: ($, { edge }) => $.evolve({ edge }) },
  parts: (p, model) => ({
    edge: model.edge,
    frame: p.part("div", (builder) =>
      builder.onMount(WatchSheet().pipe(Mount.map((edge) => FrameMessage.MovedSheet({ edge })))),
    ),
  }),
});

/**
 * Turns a `Button` into the sheet's opener or a way out of it, as in
 * `Button(h, { label: "Done", part: close })`.
 */
export type SheetPart<M> = (element: ButtonElement<M>) => ButtonElement<M>;

/**
 * What a sheet shows and does. There is no way to add classes or styles: it
 * comes from the end side on wide screens and from the bottom on phones.
 */
export type SheetOptions<M, RC, RA, RT> = {
  /**
   * Pairs with a kit `DialogTrigger` drawn elsewhere, as its `popupId`. Two
   * sheets drawn by one component, nested ones included, each need their own.
   */
  readonly id?: string | undefined;
  /** Whether the sheet shows. The caller owns it, and may refuse a close. */
  readonly open: boolean;
  readonly title: string;
  readonly description?: string | undefined;
  /** Sent for Escape, an outside press, Android back, a swipe and close buttons. */
  readonly onClose: NoInfer<M>;
  /** Sent when the form is submitted, with Enter or a submit button. */
  readonly onSubmit?: NoInfer<M> | undefined;
  readonly children: ReadonlyArray<View.Input<M, RC>>;
  /** Buttons that stay at the bottom. The header already has a close button. */
  readonly actions?: ((close: SheetPart<M>) => ReadonlyArray<View.Input<M, RA>>) | undefined;
  /** The `id` of the trigger drawn elsewhere that the sheet is open for. */
  readonly triggerId?: string | null | undefined;
  /** How a trigger drawn elsewhere was pressed, so touch opens no keyboard. */
  readonly openMethod?: DialogInteraction | null | undefined;
  /** For editors, where a stray press must not close the sheet. */
  readonly keepOpenOnOutsidePress?: boolean | undefined;
  /**
   * Initial focus goes to the title, since a sheet is mostly read. Pass `false`
   * to focus the first control, which is the close button.
   */
  readonly focusTitle?: boolean | undefined;
} & (
  | {
      /** Draws the button that opens the sheet. */
      readonly trigger: (part: SheetPart<M>) => View.Element<M, RT>;
      readonly onOpen: NoInfer<M>;
    }
  | { readonly trigger?: never; readonly onOpen?: never }
);

/**
 * A panel from the edge of the screen, for something to look at or work through
 * while keeping your place, such as an event's details, filters, timers or an
 * editor. It can be swiped away. With `onSubmit` it is a form. Its title and
 * actions stay in place while the content scrolls above an on-screen keyboard,
 * except on a very short screen, where the actions scroll with the content.
 * The keyboard can scroll content that has nothing to focus. For one short,
 * focused task, use `Dialog`.
 */
export const Sheet = <M, RC = never, RA = never, RT = never>(
  h: Html.H<M>,
  options: SheetOptions<M, RC, RA, RT>,
): View.Node<M, RC | RA | RT> => {
  const { id, onClose, onOpen, trigger } = options;
  const keep = keepWhileClosing(h, `sheet:${id ?? ""}`);

  return SheetFrame(h, {
    key: id,
    view: (sheet) =>
      KitDrawer(h, {
        key: id,
        props: {
          id,
          open: options.open,
          triggerId: options.triggerId,
          openMethod: options.openMethod,
          swipeDirection: sheet.edge,
          disablePointerDismissal: options.keepOpenOnOutsidePress,
          forceRenderBackdrop: true,
        },
        onEmit: {
          RequestedOpen: () => onOpen,
          RequestedClose: () => onClose,
          Settled: () => undefined,
          Snapped: () => undefined,
        },
        view: (drawer) => {
          const onPage = drawer.portal(h.div) !== undefined;
          const shown = keep(options, options.open, onPage, drawer.nestedDialogs > 0);
          const { actions, description, onSubmit } = shown;
          const instant = isInstant(drawer) ? "" : undefined;

          const heading = h.h2.class(
            "m-0 rounded-inner font-serif text-subtitle font-heading wrap-anywhere focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
          );

          const close = drawer.close(
            h.button.class(
              `${buttonClasses({ disabled: false, pending: false })} min-w-target shrink-0 px-0`,
            ),
          );

          const content = [
            h.div
              .class(
                "fd-sheet-grabber mx-auto mt-2 hidden h-1 w-10 flex-none rounded-pill bg-line max-sm:block",
              )
              .attr("aria-hidden", "true"),
            h.div.class("fd-sheet-header flex flex-none items-start gap-3 px-5 pt-4 pb-3").children(
              drawer
                .content(h.div.class("flex min-w-0 flex-1 flex-col gap-1 self-center"))
                .children(
                  drawer
                    .title(
                      shown.focusTitle === false
                        ? heading
                        : drawer.initialFocus(heading.attr("tabindex", "-1")),
                    )
                    .attr("dir", "auto")
                    .children(shown.title),
                  description !== undefined &&
                    drawer
                      .description(h.p.class("m-0 text-muted wrap-anywhere"))
                      .attr("dir", "auto")
                      .children(description),
                ),
              close
                .attr("type", "button")
                .attr("aria-label", "Close")
                .children(Icon(h, { icon: x })),
            ),
            drawer
              .content(
                h.div
                  .class(
                    "fd-dialog-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 wrap-break-word scroll-py-3 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus sm:focus-visible:last:rounded-es-card",
                  )
                  .onMount(TrackOverlayScroll()),
              )
              .children(...shown.children),
            actions !== undefined &&
              h.div
                .class(
                  "fd-sheet-footer flex flex-none flex-wrap justify-end gap-3 px-5 pt-3 pb-5 max-sm:*:min-w-fit max-sm:*:flex-1 max-sm:*:basis-0",
                )
                .children(...actions(drawer.close)),
          ];

          return h.div.class("contents").children(
            trigger?.(drawer.trigger),
            drawer.portal(h.div)?.children(
              drawer.backdrop(
                h.div.class(`fd-sheet-backdrop ${overlayBackdrop}`).attr("data-instant", instant),
              ),
              drawer
                .viewport(h.div.class("fd-sheet-viewport").onMount(TrackOverlayKeyboard()))
                .children(
                  drawer
                    .popup(
                      h.div
                        .class(
                          `fd-sheet flex flex-col overflow-hidden outline-none ${overlaySurface} ${overlayTiming}`,
                        )
                        .attr("data-instant", instant),
                    )
                    .children(
                      sheet
                        .frame(h.div.class("fd-sheet-frame flex min-h-0 flex-1 flex-col"))
                        .children(
                          onSubmit === undefined
                            ? content
                            : Form(h, {
                                key: id,
                                onEmit: { Submitted: () => onSubmit },
                                view: (form) =>
                                  form
                                    .root(
                                      h.form.class(
                                        "fd-sheet-form m-0 flex min-h-0 flex-1 flex-col",
                                      ),
                                    )
                                    .children(...content),
                              }),
                        ),
                    ),
                ),
            ),
          );
        },
      }),
  });
};
