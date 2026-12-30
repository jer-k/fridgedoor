import { Effect } from "effect";
import { Mount, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Tabs as KitTabs } from "effect/ui/kit";

export interface TabItem<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean | undefined;
}

export interface TabsOptions<M, R, Value extends string, A = never> {
  /** Unique among its siblings, since each set keeps its own focus and ids. */
  readonly key: string;
  readonly label: string;
  readonly value: NoInfer<Value>;
  readonly onSelect: (value: NoInfer<Value>) => M;
  readonly tabs: ReadonlyArray<TabItem<Value>>;
  readonly panel: (value: NoInfer<Value>) => View.Input<M, R>;
  /**
   * One control beside the tabs, such as a Segmented control. It ends their row,
   * or takes its own row under them when both don't fit.
   */
  readonly action?: View.Content<M, A> | null | undefined;
}

/** The side padding is a `Card`'s padding and border, so a tab's text lines up with the card below. */
const tabBase = [
  "relative box-border m-0 inline-flex min-h-target min-w-target shrink-0 items-center justify-center whitespace-nowrap border-0 border-b-3 border-solid bg-transparent px-[calc(var(--fd-ui-card-padding)+1px)] py-2 font-sans text-body font-semibold appearance-none touch-manipulation select-none tap-transparent",
  "focus-visible:outline-0 after:pointer-events-none after:absolute after:inset-0.5 after:rounded-inner focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-focus",
].join(" ");

const strip = [
  "relative box-border overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-none scroll-px-4",
  "data-overflow-left:mask-l-from-[calc(100%-var(--spacing)*4)] data-overflow-right:mask-r-from-[calc(100%-var(--spacing)*4)] forced-colors:mask-none",
].join(" ");

/**
 * Scrolls only the tab list, never the page, so that the tab is in view with
 * room for the edge fades. A tab wider than the list shows its start.
 */
const reveal = (tab: HTMLElement) => {
  const scroller = tab.parentElement?.parentElement;
  const view = tab.ownerDocument.defaultView;

  if (scroller === null || scroller === undefined || view === null) return;

  const style = view.getComputedStyle(scroller);
  const outer = scroller.getBoundingClientRect();
  const inner = tab.getBoundingClientRect();

  const room = Math.min(
    Number.parseFloat(style.scrollPaddingLeft) || 0,
    Math.max(0, (outer.width - inner.width) / 2),
  );

  const before = inner.left - (outer.left + room);
  const after = inner.right - (outer.right - room);

  const offset =
    inner.width > outer.width
      ? style.direction === "rtl"
        ? after
        : before
      : Math.min(before, 0) + Math.max(after, 0);

  if (offset !== 0) scroller.scrollBy({ left: offset, behavior: "instant" });
};

/**
 * Earlier tabs can arrive, change labels or trade places without changing the
 * selection. Observe the strip while this tab is selected. Layout offsets
 * ignore manual scrolling, so browsing other tabs doesn't pull this one back.
 */
export const RevealTab = Mount.make("RevealTab", {}, (tab: HTMLButtonElement) =>
  Effect.callback<never>((_, signal) => {
    const list = tab.parentElement;
    const scroller = list?.parentElement;
    const view = tab.ownerDocument.defaultView;

    if (!list || !scroller || !view) return;

    let left: number | undefined;
    let width: number | undefined;
    let available: number | undefined;

    const updateEdges = () => {
      const outer = scroller.getBoundingClientRect();
      const inner = list.getBoundingClientRect();
      scroller.toggleAttribute("data-overflow-left", inner.left < outer.left - 1);
      scroller.toggleAttribute("data-overflow-right", inner.right > outer.right + 1);
    };

    const update = () => {
      if (
        left !== tab.offsetLeft ||
        width !== tab.offsetWidth ||
        available !== scroller.clientWidth
      ) {
        left = tab.offsetLeft;
        width = tab.offsetWidth;
        available = scroller.clientWidth;
        reveal(list.querySelector<HTMLElement>(":focus-visible") ?? tab);
      }

      updateEdges();
    };

    scroller.addEventListener("scroll", updateEdges, { signal, passive: true });
    list.addEventListener(
      "focusin",
      (event) => {
        if (
          event.target instanceof view.HTMLButtonElement &&
          event.target.matches(":focus-visible")
        ) {
          reveal(event.target);
        }
      },
      { signal },
    );
    const sizes = new view.ResizeObserver(update);
    sizes.observe(scroller);
    sizes.observe(list);
    sizes.observe(tab);

    const order = new view.MutationObserver(update);
    order.observe(list, { childList: true, subtree: true, characterData: true });
    signal.addEventListener("abort", () => {
      sizes.disconnect();
      order.disconnect();
    });
    update();
  }),
);

/**
 * Tabs that switch between sections of a page, such as Board, My routine and
 * Streaks, with only the selected section drawn below. Don't use them to switch
 * how the same content is viewed, such as Day, Week and Month: that is the job
 * of a segmented control.
 *
 * Arrow keys move focus and Enter or Space selects. Labels never wrap: a list
 * that doesn't fit scrolls sideways and keeps the selected tab in view.
 */
export const Tabs = <M, const Value extends string, R = never, A = never>(
  h: Html.H<M>,
  options: TabsOptions<M, R, Value, A>,
) =>
  KitTabs(h, {
    key: options.key,
    props: {
      value: options.value,
      keepMounted: true,
      tabs: options.tabs.map(({ value, disabled }) => ({ value, disabled })),
    },
    onEmit: {
      Selected: ({ value }) => {
        const chosen = options.tabs.find((tab) => tab.value === value);

        return chosen === undefined ? undefined : options.onSelect(chosen.value);
      },
    },
    view: (tabs) =>
      tabs.root(h.div.class("box-border flex w-full min-w-0 flex-col gap-4")).children(
        h.div.class("flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-3").children(
          h.div.class("relative w-fit min-w-0 max-w-full").children(
            h.span.class("absolute inset-x-0 bottom-0 h-px bg-line").attr("aria-hidden", "true"),
            h.div.class(strip).children(
              tabs.list(h.div.class("flex w-max").attr("aria-label", options.label)).children(
                options.tabs.map(({ value, label, disabled }) => {
                  const selected = value === options.value;

                  const tab = tabs.tab({
                    element: h.button.class(
                      [
                        tabBase,
                        selected
                          ? "border-accent text-accent forced-colors:underline"
                          : "border-transparent text-muted",
                        disabled === true ? "cursor-default opacity-50" : "cursor-pointer",
                        !selected && disabled !== true && "hover:text-ink",
                      ]
                        .filter(Boolean)
                        .join(" "),
                    ),
                    value,
                  });

                  return (selected ? tab.onMount(RevealTab()) : tab).children(label);
                }),
              ),
            ),
          ),
          options.action !== undefined &&
            options.action !== null &&
            h.div.class("min-w-0 max-w-full").children(options.action),
        ),
        options.tabs.map(({ value }) =>
          tabs
            .panel({
              element: h.div.class(
                "box-border min-w-0 rounded-inner font-sans text-body text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
              ),
              value,
            })
            ?.children(value === options.value ? options.panel(value) : null),
        ),
      ),
  });
