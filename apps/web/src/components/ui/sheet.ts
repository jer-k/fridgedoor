import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import {
  Drawer as KitDrawer,
  Form,
  type ButtonElement,
  type DialogInteraction,
} from "effect/ui/kit";
import {
  isInstant,
  keepWhileClosing,
  overlayBackdrop,
  overlaySurface,
  overlayTiming,
  TrackOverlayKeyboard,
  TrackOverlayScroll,
} from "./internal/dialog-panel.ts";
import { Button } from "./button.ts";
import { x } from "./icons/x.ts";
import { watchSheet } from "./internal/sheet-gesture.ts";

const sheetViewport = [
  "fd-sheet-viewport fixed inset-0 box-border flex items-stretch justify-end overscroll-contain",
  "[container-name:fd-sheet] [container-type:size] [padding-block-end:var(--keyboard-inset,0px)]",
  "max-sm:items-end",
].join(" ");

const sheetPopup = [
  "fd-sheet flex flex-col overflow-hidden outline-none",
  "w-[min(--spacing(112),100%_-_--spacing(14))]",
  "border-0 border-s rounded-none rounded-ss-dialog rounded-es-dialog",
  "[padding-block:env(safe-area-inset-top)_max(0px,calc(env(safe-area-inset-bottom)_-_var(--keyboard-inset,0px)))]",
  "[padding-inline-end:env(safe-area-inset-right)]",
  "[translate:calc(var(--drawer-swipe-movement-x,0px)+var(--fd-sheet-caught-x,0px))_calc(var(--drawer-swipe-movement-y,0px)+var(--fd-sheet-caught-y,0px))]",
  "transition-[translate,opacity]",
  "data-[swipe-direction=left]:[padding-inline-end:env(safe-area-inset-left)]",
  "[&:is([data-starting-style],[data-ending-style])]:opacity-0",
  "[&[data-instant][data-touched]:not([data-ending-style])]:duration-[240ms]",
  "data-starting-style:transition-none data-caught:transition-none",
  "motion-reduce:transition-[opacity]",
  "motion-safe:[&:is([data-starting-style],[data-ending-style])]:opacity-100",
  "motion-safe:sm:[&:is([data-starting-style],[data-ending-style])]:[translate:100%_0]",
  "motion-safe:sm:[&[data-swipe-direction=left]:is([data-starting-style],[data-ending-style])]:[translate:-100%_0]",
  "data-ending-style:data-swipe-dismiss:duration-[clamp(90ms,calc(var(--drawer-swipe-strength,1)*450ms),220ms)]",
  "data-ending-style:data-swipe-dismiss:ease-[cubic-bezier(0.25,0.5,0.5,1)]",
  "max-sm:w-full max-sm:max-h-[min(90%,calc(100%_-_env(safe-area-inset-top)))]",
  "max-sm:border-s-0 max-sm:border-t max-sm:rounded-t-dialog max-sm:rounded-b-none",
  "max-sm:[padding-block:0_max(0px,calc(env(safe-area-inset-bottom)_-_var(--keyboard-inset,0px)))]",
  "max-sm:[padding-inline:env(safe-area-inset-left)_env(safe-area-inset-right)]",
  "max-sm:data-[swipe-direction=left]:[padding-inline:env(safe-area-inset-right)_env(safe-area-inset-left)]",
  "motion-safe:max-sm:[&:is([data-starting-style],[data-ending-style])]:[translate:0_100%]",
].join(" ");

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

export type SheetPart<M> = (element: ButtonElement<M>) => ButtonElement<M>;

export type SheetOptions<M, RC, RA, RT> = {
  /**
   * Pairs with a kit `DialogTrigger` drawn elsewhere, as its `popupId`. Two
   * sheets drawn by one component, nested ones included, each need their own.
   */
  readonly id?: string | undefined;
  readonly open: boolean;
  readonly title: string;
  readonly description?: string | undefined;
  /** Sent for Escape, an outside press, Android back, a swipe and close buttons. */
  readonly onClose: NoInfer<M>;
  /** Fades the header Close button and keeps it focusable but inactive during a save. */
  readonly saving?: boolean | undefined;
  readonly onSubmit?: NoInfer<M> | undefined;
  readonly children: ReadonlyArray<View.Input<M, RC>>;
  /** Buttons that stay at the bottom. The header already has a close button. */
  readonly actions?: ((close: SheetPart<M>) => ReadonlyArray<View.Input<M, RA>>) | undefined;
  readonly triggerId?: string | null | undefined;
  /** How a trigger drawn elsewhere was pressed, so touch opens no keyboard. */
  readonly openMethod?: DialogInteraction | null | undefined;
  readonly keepOpenOnOutsidePress?: boolean | undefined;
  /**
   * Initial focus goes to the title, since a sheet is mostly read. Pass `false`
   * to focus the first control, which is the close button.
   */
  readonly focusTitle?: boolean | undefined;
} & (
  | {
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
            "m-0 rounded-inner font-serif text-subtitle font-heading wrap-anywhere focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus [@container_fd-sheet_(height<22rem)]:text-heading",
          );

          const content = [
            h.div
              .class(
                "fd-sheet-grabber mx-auto mt-2 h-1 w-10 flex-none rounded-pill bg-line sm:hidden [@container_fd-sheet_(height<22rem)]:hidden",
              )
              .attr("aria-hidden", "true"),
            h.div
              .class(
                "fd-sheet-header flex flex-none items-start gap-3 px-5 pt-4 pb-3 [@container_fd-sheet_(height<22rem)]:pt-2 [@container_fd-sheet_(height<22rem)]:pb-1",
                actions !== undefined &&
                  "[@container_fd-sheet_(height<16rem)]:sticky [@container_fd-sheet_(height<16rem)]:top-0 [@container_fd-sheet_(height<16rem)]:z-1 [@container_fd-sheet_(height<16rem)]:bg-surface",
              )
              .children(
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
                        .description(
                          h.p.class(
                            "m-0 text-muted wrap-anywhere [@container_fd-sheet_(height<22rem)]:sr-only",
                          ),
                        )
                        .attr("dir", "auto")
                        .children(description),
                  ),
                Button(h, {
                  iconOnly: true,
                  label: "Close",
                  icon: x,
                  part: drawer.close,
                  disabled: shown.saving,
                  keepFocusWhenDisabled: true,
                }),
              ),
            drawer
              .content(
                h.div
                  .class(
                    "fd-dialog-body flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 wrap-break-word scroll-py-3 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus sm:focus-visible:last:rounded-es-card",
                    actions !== undefined &&
                      "[@container_fd-sheet_(height<16rem)]:flex-none [@container_fd-sheet_(height<16rem)]:overflow-visible [@container_fd-sheet_(height<16rem)]:after:content-none",
                  )
                  .onMount(TrackOverlayScroll()),
              )
              .children(...shown.children),
            actions !== undefined &&
              h.div
                .class(
                  "fd-sheet-footer flex flex-none flex-wrap justify-end gap-3 px-5 pt-3 pb-5 max-sm:*:min-w-fit max-sm:*:flex-1 max-sm:*:basis-0 [@container_fd-sheet_(height<22rem)]:pt-1.5 [@container_fd-sheet_(height<22rem)]:pb-2",
                )
                .children(...actions(drawer.close)),
          ];

          return h.div.class("contents").children(
            trigger?.(drawer.trigger),
            drawer.portal(h.div)?.children(
              drawer.backdrop(
                h.div
                  .class(
                    `fd-sheet-backdrop ${overlayBackdrop} [opacity:calc(var(--fd-sheet-scrim,1)*(1-var(--drawer-swipe-progress,0)))] data-swiping:transition-none data-caught:transition-none`,
                  )
                  .attr("data-instant", instant),
              ),
              drawer.viewport(h.div.class(sheetViewport).onMount(TrackOverlayKeyboard())).children(
                drawer
                  .popup(
                    h.div
                      .class(`${sheetPopup} ${overlaySurface} ${overlayTiming}`)
                      .attr("data-instant", instant),
                  )
                  .children(
                    sheet
                      .frame(
                        h.div.class(
                          "fd-sheet-frame flex min-h-0 flex-1 flex-col",
                          actions !== undefined &&
                            "[@container_fd-sheet_(height<16rem)]:overflow-y-auto [@container_fd-sheet_(height<16rem)]:overscroll-contain [@container_fd-sheet_(height<16rem)]:scroll-pt-[calc(var(--fd-orchard-target-size)+var(--fd-ui-spacing)*3)]",
                        ),
                      )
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
                                      actions !== undefined &&
                                        "[@container_fd-sheet_(height<16rem)]:flex-none",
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
