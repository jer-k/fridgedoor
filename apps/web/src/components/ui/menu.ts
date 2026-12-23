import { Effect, Stream } from "effect";
import { Mount, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Menu as KitMenu, type ButtonElement } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import {
  popupPositioner,
  popupRoot,
  popupSpacing,
  popupSurface,
  trackPopupInput,
} from "./internal/popup-look.ts";

/** Turns a `Button` into the menu's trigger, as in `Button(h, { label: "More", part })`. */
export type MenuPart<M> = (element: ButtonElement<M>) => ButtonElement<M>;

/** One thing the menu does, such as "Skip today". */
export type MenuAction<M> = {
  /** Unique among all of the menu's actions, in every group. */
  readonly key: string;
  readonly label: string;
  readonly icon?: IconGlyph | undefined;
  /** Sent once when the action is picked, before `onClose`. */
  readonly onPress: NoInfer<M>;
  /** `"danger"` for an action that destroys something, such as "Delete". */
  readonly tone?: "danger" | undefined;
  /** Shown muted. It can be highlighted, as screen readers expect, but not picked. */
  readonly disabled?: boolean | undefined;
  readonly title?: never;
  readonly items?: never;
};

/** Actions under a heading, such as "Move to…". */
export type MenuGroup<M> = {
  /** Unique among the menu's groups. */
  readonly key: string;
  readonly title: string;
  readonly items: ReadonlyArray<MenuAction<M>>;
  readonly onPress?: never;
  readonly icon?: never;
  readonly tone?: never;
  readonly disabled?: never;
};

/**
 * What a menu shows and does. There is no way to add classes or styles, and no
 * submenus, checkable items or free content.
 */
export type MenuOptions<M, RT> = {
  /** Unique on the page and stable across renders, since lists draw many menus. */
  readonly id: string;
  /** Whether the menu shows. The caller owns it. */
  readonly open: boolean;
  readonly onOpen: NoInfer<M>;
  /**
   * Sent for Escape, Tab, an outside press, the trigger and after an action.
   * A picked action sends its `onPress` first and this second, from one press,
   * so `onPress` still sees the menu open and this must only close it.
   */
  readonly onClose: NoInfer<M>;
  /** Draws the button that opens the menu. Its name is the menu's name. */
  readonly trigger: (part: MenuPart<M>) => View.Element<M, RT>;
  /** In order. A separator is drawn wherever a group begins or ends. */
  readonly items: ReadonlyArray<MenuAction<M> | MenuGroup<M>>;
  /** The edge of the trigger the menu lines up with, `"start"` by default. */
  readonly align?: "start" | "end" | undefined;
};

const item =
  "box-border flex min-h-target min-w-0 items-center gap-3 rounded-inner px-3 py-2 text-start select-none tap-transparent touch-manipulation data-highlighted:bg-fill focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus";

const tone = (action: MenuAction<unknown>) => {
  if (action.disabled === true) return "cursor-default text-muted";

  return action.tone === "danger" ? "cursor-pointer text-danger" : "cursor-pointer text-ink";
};

/** The row that takes over when the one at `index` goes, or whatever is nearest. */
const neighbor = (container: Element, index: number): HTMLElement | null => {
  const next = container.children[Math.min(index, container.children.length - 1)];
  const controls = "button:not(:disabled), a[href], input:not(:disabled), [tabindex='0']";

  return (
    next?.querySelector<HTMLElement>("[data-menu-trigger]:not(:disabled)") ??
    next?.querySelector<HTMLElement>(controls) ??
    container.querySelector<HTMLElement>(controls)
  );
};

/**
 * A menu removed with its row, such as by "Delete", would drop focus on the
 * page. This remembers where the menu sat while it had focus, and moves focus
 * to the row now there.
 */
const trackFocus = (root: Element) => {
  const document = root.ownerDocument;
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let places: Array<readonly [Element, number]> | undefined;

  const remember = () => {
    places = [];

    for (let node = root; node.parentElement !== null; node = node.parentElement) {
      const container = node.parentElement;

      places.push([container, Array.from(container.children).indexOf(node)]);
    }
  };

  const forget = (event: Event) => {
    if (event.target instanceof Node && !root.contains(event.target)) places = undefined;
  };

  root.addEventListener("focusin", remember, options);
  document.addEventListener("focusin", forget, options);
  document.addEventListener("pointerdown", forget, options);

  return () => {
    listeners.abort();

    if (places === undefined) return;
    const remembered = places;

    document.defaultView?.requestAnimationFrame(() => {
      const active = document.activeElement;

      if (root.isConnected || (active !== null && active !== document.body)) return;
      const body = remembered.findIndex(([container]) => container === document.body);

      const left = remembered
        .slice(0, body < 0 ? remembered.length : body)
        .filter(([container]) => container.isConnected);

      for (const [container, index] of left) {
        const target = neighbor(container, index);

        if (target !== null) return target.focus();
      }

      const nearest = left[0]?.[0];

      if (!(nearest instanceof HTMLElement)) return;
      nearest.tabIndex = -1;
      nearest.addEventListener("blur", () => nearest.removeAttribute("tabindex"), { once: true });
      nearest.focus();
    });
  };
};

/**
 * Makes a keyboard-driven menu instant, and keeps focus on the page when an
 * action removes the menu. Exported so scene tests can acknowledge it.
 */
export const TrackMenuRoot = Mount.makeStream("TrackMenuRoot", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => [trackPopupInput(root), trackFocus(root)]),
      (cleanups) => Effect.sync(() => cleanups.forEach((cleanup) => cleanup())),
    ),
  ),
);

/**
 * A short list of actions behind a button, such as "Edit", "Skip today" and
 * "Delete" behind a chore's "More". Actions only: to pick a value use a
 * Select, to go somewhere use navigation, and for anything richer use a
 * Popover.
 */
export const Menu = <M, RT = never>(
  h: Html.H<M>,
  options: MenuOptions<M, RT>,
): View.Node<M, RT> => {
  const { id, items, onClose, onOpen, trigger } = options;

  const sections: Array<MenuGroup<M> | Array<MenuAction<M>>> = [];

  for (const entry of items) {
    const last = sections.at(-1);

    if (entry.items !== undefined) sections.push(entry);
    else if (Array.isArray(last)) last.push(entry);
    else sections.push([entry]);
  }

  const actions = items.flatMap((entry) => (entry.items === undefined ? [entry] : entry.items));
  const hasIcons = actions.some((action) => action.icon !== undefined);
  const byKey = new Map(actions.map((action) => [action.key, action]));

  return KitMenu(h, {
    key: id,
    props: {
      id,
      open: options.open,
      items: actions.map(({ key, label, disabled }) => ({ value: key, label, disabled })),
      align: options.align ?? "start",
      ...popupSpacing,
    },
    onEmit: {
      RequestedOpen: () => onOpen,
      RequestedClose: () => onClose,
      Picked: ({ value }) => byKey.get(value)?.onPress,
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (menu) => {
      const draw = (action: MenuAction<M>) =>
        menu
          .item({ element: h.div.class(`${item} ${tone(action)}`), value: action.key })
          .children(
            hasIcons &&
              h.span
                .class("flex w-5 flex-none justify-center")
                .children(action.icon !== undefined && Icon(h, { icon: action.icon })),
            h.span.class("min-w-0 wrap-anywhere").attr("dir", "auto").children(action.label),
          );

      return h.div
        .key(id)
        .class(popupRoot)
        .onMount(TrackMenuRoot())
        .children(
          trigger((element) => menu.trigger({ element })),
          menu.positioner(h.div.class(popupPositioner)).children(
            menu.popup(h.div.class(`${popupSurface} rounded-control p-1`)).children(
              sections.map((section, index) =>
                h.div.class("contents").children(
                  index > 0 && menu.separator(h.div.class("mx-2 my-1 h-px bg-line")),
                  Array.isArray(section)
                    ? section.map(draw)
                    : menu.group({ element: h.div, group: section.key }).children(
                        menu
                          .groupLabel({
                            element: h.div.class("px-3 py-2 text-caption text-muted wrap-anywhere"),
                            group: section.key,
                          })
                          .attr("dir", "auto")
                          .children(section.title),
                        section.items.map(draw),
                      ),
                ),
              ),
            ),
          ),
        );
    },
  });
};
