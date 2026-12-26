import { Effect, Stream } from "effect";
import { Mount, View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Menu as KitMenu, type ButtonElement, type MenuItem } from "effect/ui/kit";
import { Icon, type IconGlyph } from "./icon.ts";
import { check } from "./icons/check.ts";
import { rescuePopupFocus } from "./internal/popup-focus.ts";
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
  /**
   * Unique among all of the menu's actions, in every group. It names one action:
   * never give it to a different one, such as "Undo" taking the key of "Skip",
   * since a finger held on the old one would then pick the new one.
   */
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
  readonly choices?: never;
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
  readonly choices?: never;
};

/** One of the values a `MenuChoices` offers, such as "By person". */
export type MenuChoice<M> = {
  /** Unique among all of the menu's actions and choices. */
  readonly key: string;
  readonly label: string;
  /** Sent once when the choice is picked, before `onClose`. Not sent for the current one. */
  readonly onPress: NoInfer<M>;
};

/**
 * Values of which one is current, shown with a check, such as which view of a
 * page is showing. Use it to switch what a page shows from the same menu as
 * that page's actions. For a value in a form use a `Select`. A menu may hold
 * more than one, each with its own check, but one is what a menu reads well
 * with.
 */
export type MenuChoices<M> = {
  /** Unique among the menu's groups. */
  readonly key: string;
  /** Names the group, such as "View". */
  readonly title: string;
  /** Keeps `title` for assistive technology and draws no heading. */
  readonly titleHidden?: boolean | undefined;
  /** The `key` of the current choice, or `null` for none. The caller owns it. */
  readonly current: string | null;
  readonly choices: ReadonlyArray<MenuChoice<M>>;
  readonly items?: never;
  readonly onPress?: never;
  readonly icon?: never;
  readonly tone?: never;
  readonly disabled?: never;
};

/**
 * What a menu shows and does. There is no way to add classes or styles, and no
 * submenus, checkboxes or free content. The only checkable items are those of a
 * `MenuChoices`.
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
  /** In order. A separator is drawn wherever a group or a `MenuChoices` begins or ends. */
  readonly items: ReadonlyArray<MenuAction<M> | MenuGroup<M> | MenuChoices<M>>;
  /** The edge of the trigger the menu lines up with, `"start"` by default. */
  readonly align?: "start" | "end" | undefined;
};

const heading = "px-3 py-2 text-caption text-muted wrap-anywhere";

const item =
  "box-border flex min-h-target min-w-0 items-center gap-3 rounded-inner px-3 py-2 text-start select-none tap-transparent touch-manipulation data-highlighted:bg-fill focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus";

const tone = (action: MenuAction<unknown>) => {
  if (action.disabled === true) return "cursor-default text-muted";

  return action.tone === "danger" ? "cursor-pointer text-danger" : "cursor-pointer text-ink";
};

const menuItem = "[data-menu-item]";

/** How far a finger may drift and still have pressed, the same as the kit's long press. */
const touchSlop = 10;

/**
 * Makes a lifted finger pick what it went down on. The browser picks whatever
 * is under the finger when it lifts, which is something else when a live update
 * has moved the menu. Only then does this step in: it stops the browser's press
 * and presses the item the finger went down on, if that's still there. It
 * listens on that element itself, which gets the finger's later events even
 * once it's off the page. A press still held when the menu goes keeps its
 * listeners until it lifts, so that it presses nothing else. A press from a
 * script would leave a ring on the trigger, so the trigger takes focus first,
 * without one.
 */
function pickWhatWasPressed(root: HTMLElement): () => void {
  const listeners = new AbortController();
  let held = new AbortController();

  const keyOf = (element: Element | null | undefined) =>
    element?.closest(menuItem)?.getAttribute("data-menu-item") ?? null;

  const press = (event: PointerEvent) => {
    held.abort();
    held = new AbortController();
    const { target } = event;

    if (event.pointerType !== "touch" || !event.isPrimary) return;

    if (!(target instanceof HTMLElement || target instanceof SVGElement)) return;

    if (target.closest('[role="menu"]') === null) return;

    const { signal } = held;
    const { clientX, clientY } = event;
    const key = keyOf(target);
    const off = target.closest(menuItem)?.getAttribute("aria-disabled") === "true";
    let slid = false;

    const drop = () => held.abort();

    const follow = (move: Event) => {
      if (!(move instanceof TouchEvent)) return;
      const touch = move.changedTouches[0];

      if (move.touches.length > 1 || touch === undefined) return drop();

      slid ||= Math.hypot(touch.clientX - clientX, touch.clientY - clientY) > touchSlop;
    };

    const lift = (end: Event) => {
      if (!(end instanceof TouchEvent)) return;
      const touch = end.changedTouches[0];
      drop();

      if (touch === undefined) return;

      const under = root.ownerDocument.elementFromPoint(touch.clientX, touch.clientY);

      if (root.isConnected && (root.contains(under) ? keyOf(under) : null) === key) return;

      end.preventDefault();

      if (slid || off || !root.isConnected) return;

      const item = [...root.querySelectorAll(menuItem)].find((each) => keyOf(each) === key);

      if (item === undefined) return;

      root
        .querySelector<HTMLElement>("[data-menu-trigger]")
        ?.focus({ preventScroll: true, focusVisible: false });
      item.dispatchEvent(
        new PointerEvent("click", { bubbles: true, cancelable: true, pointerType: "touch" }),
      );
    };

    target.addEventListener("touchmove", follow, { passive: true, signal });
    target.addEventListener("touchend", lift, { passive: false, signal });
    target.addEventListener("touchcancel", drop, { signal });
    target.addEventListener("contextmenu", drop, { signal });
  };

  root.addEventListener("pointerdown", press, { capture: true, signal: listeners.signal });

  return () => listeners.abort();
}

/**
 * Makes a keyboard-driven menu instant, keeps a lifted finger on what it
 * pressed, and keeps focus on the page when an action removes the menu.
 * Exported so scene tests can acknowledge it.
 */
export const TrackMenuRoot = Mount.makeStream("TrackMenuRoot", {}, (root: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => [
        trackPopupInput(root),
        rescuePopupFocus(root, "[data-menu-trigger]"),
        pickWhatWasPressed(root),
      ]),
      (cleanups) => Effect.sync(() => cleanups.forEach((cleanup) => cleanup())),
    ),
  ),
);

/**
 * A short list of actions behind a button, such as "Edit", "Skip today" and
 * "Delete" behind a chore's "More". It can also switch between a few values
 * with a `MenuChoices`, such as a page's views. To pick a value in a form use
 * a Select, to go somewhere use navigation, and for anything richer use a
 * Popover.
 */
export const Menu = <M, RT = never>(
  h: Html.H<M>,
  options: MenuOptions<M, RT>,
): View.Node<M, RT> => {
  const { id, items, onClose, onOpen, trigger } = options;

  const sections: Array<MenuGroup<M> | MenuChoices<M> | Array<MenuAction<M>>> = [];

  for (const entry of items) {
    const last = sections.at(-1);

    if (entry.items !== undefined || entry.choices !== undefined) sections.push(entry);
    else if (Array.isArray(last)) last.push(entry);
    else sections.push([entry]);
  }

  const actions = items.flatMap((entry) => {
    if (entry.choices !== undefined) return [];

    return entry.items === undefined ? [entry] : entry.items;
  });

  const hasIcons = actions.some((action) => action.icon !== undefined);
  const picks = new Map<string, M | undefined>();
  const kitItems: Array<MenuItem> = [];

  const add = (action: MenuAction<M>) => {
    picks.set(action.key, action.onPress);
    kitItems.push({ value: action.key, label: action.label, disabled: action.disabled });
  };

  for (const entry of items) {
    if (entry.choices !== undefined) {
      for (const { key, label, onPress } of entry.choices) {
        const checked = key === entry.current;

        picks.set(key, checked ? undefined : onPress);
        kitItems.push({ value: key, label, checked });
      }
    } else if (entry.items === undefined) add(entry);
    else entry.items.forEach(add);
  }

  return KitMenu(h, {
    key: id,
    props: {
      id,
      open: options.open,
      items: kitItems,
      align: options.align ?? "start",
      ...popupSpacing,
    },
    onEmit: {
      RequestedOpen: () => onOpen,
      RequestedClose: () => onClose,
      Picked: ({ value }) => picks.get(value),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (menu) => {
      const slot = (icon: IconGlyph | undefined) =>
        hasIcons &&
        h.span
          .class("flex w-5 flex-none justify-center")
          .children(icon !== undefined && Icon(h, { icon }));

      const draw = (action: MenuAction<M>) =>
        menu
          .item({ element: h.div.class(`${item} ${tone(action)}`), value: action.key })
          .children(
            slot(action.icon),
            h.span.class("min-w-0 wrap-anywhere").attr("dir", "auto").children(action.label),
          );

      const drawChoice = ({ key, label }: MenuChoice<M>) =>
        menu
          .radioItem({
            element: h.div.class(`${item} cursor-pointer text-ink`),
            value: key,
            closeOnClick: true,
          })
          .children(
            slot(undefined),
            h.span.class("min-w-0 flex-1 wrap-anywhere").attr("dir", "auto").children(label),
            h.span
              .class("flex w-5 flex-none justify-center text-accent")
              .attr("aria-hidden", "true")
              .children(
                menu
                  .radioItemIndicator({ element: h.span.class("flex"), value: key })
                  ?.children(Icon(h, { icon: check })),
              ),
          );

      const drawChoices = ({ choices, key, title, titleHidden }: MenuChoices<M>) => {
        const titleId = h.id(`${id}-choices-${key}`);
        const hidden = titleHidden === true;

        return menu
          .radioGroup(
            hidden
              ? h.div.key(key).attr("aria-label", title)
              : h.div.key(key).attr("aria-labelledby", titleId),
          )
          .children(
            !hidden && h.div.id(titleId).class(heading).attr("dir", "auto").children(title),
            choices.map(drawChoice),
          );
      };

      const drawGroup = (section: MenuGroup<M>) =>
        menu.group({ element: h.div, group: section.key }).children(
          menu
            .groupLabel({ element: h.div.class(heading), group: section.key })
            .attr("dir", "auto")
            .children(section.title),
          section.items.map(draw),
        );

      return h.div
        .key(id)
        .class(popupRoot)
        .onMount(TrackMenuRoot())
        .children(
          trigger((element) => menu.trigger({ element })),
          menu
            .positioner(h.div.class(popupPositioner))
            .children(
              menu
                .popup(h.div.class(`${popupSurface} rounded-control p-1`))
                .children(
                  sections.map((section, index) =>
                    h.div
                      .class("contents")
                      .children(
                        index > 0 && menu.separator(h.div.class("mx-2 my-1 h-px bg-line")),
                        Array.isArray(section)
                          ? section.map(draw)
                          : section.choices === undefined
                            ? drawGroup(section)
                            : drawChoices(section),
                      ),
                  ),
                ),
            ),
        );
    },
  });
};
