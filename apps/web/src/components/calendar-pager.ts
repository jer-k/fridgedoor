import { Pager, type PagerProps } from "@fridgedoor/components/pager";
import { Effect, Schema, Stream } from "effect";
import { Component, Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "@fridgedoor/components/pager/base.css";

/** Returns focus to the pager when a change makes its focused period inert or removes it. */
const KeepPeriodFocus = Mount.make(
  "KeepCalendarPagerFocus",
  { args: { index: Schema.Int } },
  (root: HTMLElement, initial, changes) =>
    Effect.gen(function* () {
      const { ownerDocument } = root;
      const window = ownerDocument.defaultView;

      if (window === null) return Component.noop;

      const currentPage = () =>
        root.querySelector(
          ":scope > .fd-calendar-pager__viewport > [data-part='track'] > [data-current]",
        );

      const listeners = new AbortController();
      const { signal } = listeners;
      let index = initial.index;
      let focusedPage: Element | null = null;
      let focusTimer: number | undefined;

      const rememberFocus = () => {
        const page = currentPage();
        focusedPage = page?.contains(ownerDocument.activeElement) ? page : null;
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => {
          rememberFocus();
          root.addEventListener("focusin", rememberFocus, { signal });
          root.addEventListener(
            "focusout",
            () => {
              window.clearTimeout(focusTimer);
              focusTimer = window.setTimeout(rememberFocus, 0);
            },
            { signal },
          );
        }),
        () =>
          Effect.sync(() => {
            listeners.abort();
            window.clearTimeout(focusTimer);
          }),
      );

      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => {
          if (index === next.index) return;
          index = next.index;
          const active = ownerDocument.activeElement;

          if (
            focusedPage !== null &&
            focusedPage !== currentPage() &&
            (focusedPage.contains(active) || active === ownerDocument.body)
          ) {
            root.focus({ preventScroll: true });
          }

          rememberFocus();
        }),
      );

      return Component.noop;
    }),
);

export interface CalendarPagerOptions<M, R = never> {
  readonly key: string;
  /** Use consecutive safe integers for adjacent periods. Accept requests by updating this index. */
  readonly index: number;
  readonly min?: number | undefined;
  readonly max?: number | undefined;
  /** Defaults to the nearest Effect UI DirectionProvider, then left to right. */
  readonly direction?: PagerProps["direction"];
  readonly label: string;
  readonly periodLabel: string;
  readonly renderPeriod: (index: number) => View.Input<M, R>;
  readonly onRequestPeriod: (index: number) => NoInfer<M>;
}

/**
 * Orchard calendar paging for touch and pen. Page Up, Page Down, and Alt+Left/Right work
 * while the pager region itself has focus. Pair it with the owner's previous/next controls
 * (such as DateNavigator), using the same bounds and Orchard touch targets.
 * Give vertically scrolling schedules a constrained height and `touch-action: pan-y pinch-zoom`.
 * Mark native horizontal scrollers or other gesture-owning surfaces with `data-swipe-ignore`
 * and let those surfaces set their own `touch-action`.
 */
export function CalendarPager<M, R = never>(h: Html.H<M>, options: CalendarPagerOptions<M, R>) {
  const { key, index, min, max, direction, label, periodLabel, onRequestPeriod, renderPeriod } =
    options;

  return Pager(h, {
    key,
    props: {
      index,
      min,
      max,
      direction,
      label,
      roleDescription: "calendar pager",
      keyboard: true,
      wheel: false,
    },
    onEmit: { RequestedPage: ({ index }) => onRequestPeriod(index) },
    view: (pager) =>
      pager
        .root(
          h.section
            .class(
              "fd-calendar-pager relative grid min-inline-0 min-block-0 grid-rows-1 rounded-card shadow-panel text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
            )
            .style({ font: "var(--fd-orchard-text-size) / 1.4 var(--fd-orchard-font)" })
            .onMount(KeepPeriodFocus({ index })),
        )
        .children(
          pager
            .viewport(
              h.div
                .class(
                  "fd-calendar-pager__viewport min-inline-0 rounded-card border border-solid border-line bg-surface",
                )
                .on("keydown", () => undefined),
            )
            .children(
              pager
                .track(h.div)
                .children(
                  pager.pages.map(({ index, page }) =>
                    page(h.div.key(String(index))).children(renderPeriod(index)),
                  ),
                ),
            ),
          pager.announcer(h.p).children(pager.announcedIndex === index ? periodLabel : ""),
        ),
  });
}
