import { Effect, Predicate, Stream } from "effect";
import { Mount, type Component, type View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Form, VirtualKeyboard, type Dialog as KitDialog } from "effect/ui/kit";
import { watchReveal } from "./reveal-field.ts";
import "./dialog-panel.css";

export type OverlayParts = Component.Headless.Parts<typeof KitDialog>;

/** The look of anything that floats above the page. Add the corners it needs. */
export const overlaySurface =
  "box-border border border-solid border-line bg-surface font-sans text-body text-ink shadow-panel";

/**
 * Durations and easing for an overlay. Pair it with `fd-overlay-motion`, or
 * with a transition that names its own properties. `data-instant` turns the
 * motion off.
 */
export const overlayTiming =
  "ease-out duration-dialog data-ending-style:duration-dialog-exit data-instant:duration-0";

export const overlayBackdrop = `fixed inset-0 bg-scrim transition-opacity data-starting-style:opacity-0 data-ending-style:opacity-0 ${overlayTiming}`;

/**
 * The layer that places a dialog: centered, or at the bottom edge on phones,
 * and above the on-screen keyboard. Mount `TrackOverlayKeyboard` on it.
 * Route outside presses to the backdrop. Its :active rule gives Chromium
 * a touch target beside the focusable popup. Without it, taps on narrow
 * strips of backdrop can land on the header instead.
 */
export const dialogViewport =
  "fd-dialog-viewport pointer-events-none fixed inset-0 box-border flex items-center justify-center max-sm:items-end";

export const dialogPopup = `fd-overlay-motion fd-dialog-motion pointer-events-auto flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-dialog outline-none max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 ${overlaySurface} ${overlayTiming}`;

/** Whether the keyboard asked for this open or close, which then has no motion. */
export const isInstant = (parts: OverlayParts) =>
  (parts.open ? parts.openMethod : parts.closeMethod) === "keyboard";

export const TrackOverlayKeyboard = Mount.makeStream(
  "TrackOverlayKeyboard",
  { args: {} },
  (node: HTMLElement) =>
    VirtualKeyboard.watch(node).pipe(
      Stream.tap((band) =>
        Effect.sync(() => {
          if (band === null) return void node.style.removeProperty("--keyboard-inset");

          node.style.setProperty("--keyboard-inset", `${band.inset}px`);

          const field = VirtualKeyboard.textFieldOf(node.ownerDocument.activeElement);

          if (field !== null && node.contains(field)) field.scrollIntoView({ block: "nearest" });
        }),
      ),
      Stream.drain,
    ),
);

const controls =
  "a[href],area[href],input,select,textarea,button,summary,iframe,audio[controls],video[controls],[contenteditable],[tabindex]";

const takesTab = (element: HTMLElement) =>
  (element.hasAttribute("tabindex")
    ? element.tabIndex >= 0
    : element.isContentEditable || element.tabIndex >= 0) &&
  !element.matches(":disabled") &&
  element.closest("[inert]") === null &&
  element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility !== "hidden";

/**
 * Makes an overlay's scrolling content a Tab stop while it overflows and holds
 * none, named by the overlay's title, so the keyboard can scroll it. Waits for
 * the overlay to take focus, so the stop never takes initial focus. A stop that
 * goes away while focused hands focus to the title. Returns how to stop.
 */
const watchScroll = (content: HTMLElement): (() => void) => {
  const document = content.ownerDocument;
  const view = document.defaultView;
  const popup = content.closest<HTMLElement>("[role=dialog],[role=alertdialog]");

  if (view === null || popup === null) return () => {};

  const listening = new AbortController();
  let entered = false;

  const focusTitle = (id: string) => {
    const title = document.getElementById(id);

    if (title === null) return;

    if (!title.hasAttribute("tabindex")) {
      title.setAttribute("tabindex", "-1");
      title.addEventListener("blur", () => title.removeAttribute("tabindex"), {
        once: true,
        signal: listening.signal,
      });
    }

    title.focus();
  };

  const update = () => {
    const title = popup.getAttribute("aria-labelledby");

    entered ||= popup.contains(document.activeElement);

    if (!entered || title === null) return;

    const stop =
      content.scrollHeight - content.clientHeight > 1 &&
      /auto|scroll/u.test(getComputedStyle(content).overflowY) &&
      !Array.from(content.querySelectorAll<HTMLElement>(controls)).some(takesTab);

    if (stop === content.hasAttribute("tabindex")) return;

    if (stop) {
      content.setAttribute("tabindex", "0");
      content.setAttribute("role", "group");
      content.setAttribute("aria-labelledby", title);
    } else {
      if (document.activeElement === content) focusTitle(title);

      for (const name of ["tabindex", "role", "aria-labelledby"]) content.removeAttribute(name);
    }
  };

  const header = content.querySelector<HTMLElement>(":scope > .fd-dialog-header");
  const frame = content.closest<HTMLElement>(".fd-dialog-frame");

  const sizes = new view.ResizeObserver(() => {
    if (header !== null && frame !== null) {
      const height = header.offsetHeight;
      const pinned = height * 2 <= Math.min(content.clientHeight, frame.clientHeight);

      header.toggleAttribute("data-pinned", pinned);
      frame.style.setProperty("--fd-dialog-pinned", pinned ? `${height}px` : "0px");
    }

    update();
  });

  const measure = () => {
    sizes.disconnect();

    sizes.observe(content);

    if (frame !== null) sizes.observe(frame);

    for (const child of content.children) sizes.observe(child);
  };

  const changes = new view.MutationObserver((records) => {
    if (records.some((record) => record.type === "childList")) measure();

    update();
  });

  changes.observe(content, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  popup.addEventListener("focusin", update, { signal: listening.signal });
  measure();
  update();

  return () => {
    listening.abort();
    sizes.disconnect();
    changes.disconnect();
  };
};

/**
 * Lets the keyboard scroll an overlay's content when nothing in it takes
 * focus. In a dialog, keep the title pinned only while at least half the scroll
 * area remains available for reading.
 */
export const TrackOverlayScroll = Mount.makeStream(
  "TrackOverlayScroll",
  { args: {} },
  (node: HTMLElement) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => watchScroll(node)),
        (stop) => Effect.sync(stop),
      ),
    ),
);

/**
 * Keeps a dialog's focused field in view together with its hint and error.
 * Mount it on the element that fills the popup.
 */
export const RevealDialogField = Mount.makeStream(
  "RevealDialogField",
  { args: {} },
  (node: HTMLElement) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => watchReveal(node, ".fd-dialog-header[data-pinned]")),
        (stop) => Effect.sync(stop),
      ),
    ),
);

const kept = new WeakMap<object, unknown>();

const anchorOf = <M>(h: Html.H<M>, key: string) => h.div.key(key);

/**
 * Lets a closing overlay go on showing what it showed last, since a page often
 * clears or renames it in the update that closes it. Call this while the page
 * draws, with an `id` of the overlay's own, and call what it returns while the
 * overlay draws: `current` comes back while it's `open`, and what was last open
 * while it closes. Nothing is held once it has left the page, or while another
 * dialog is open over it: a question drawn inside can only close if the content
 * around it is still drawn, and until it does, the page stays inert and focus
 * can't go back.
 */
export const keepWhileClosing = <M>(h: Html.H<M>, id: string) => {
  const anchor = h.lazy(anchorOf, `fd-overlay:${id}`);

  return <T>(current: T, open: boolean, onPage: boolean, under: boolean): T => {
    if (open && !under) kept.set(anchor, current);
    else if (open || !onPage) kept.delete(anchor);
    else {
      // SAFETY: one anchor belongs to one overlay, which always keeps the same type.
      const last = kept.get(anchor) as T | undefined;

      return last ?? current;
    }

    return current;
  };
};

export type DialogDescription = string | ReadonlyArray<string | { readonly strong: string }>;

const descriptionText = <M>(h: Html.H<M>, description: DialogDescription) =>
  Predicate.isString(description)
    ? [description]
    : description.map((part) =>
        Predicate.isString(part)
          ? part
          : h.strong.class("font-semibold text-ink").attr("dir", "auto").children(part.strong),
      );

/**
 * A widget move can call showModal again on an already open dialog. Once
 * someone focuses another control, the browser must not use the opening
 * target again. Waiting for the opening animation loses fast input.
 */
export const InitialDialogFocus = Mount.makeStream(
  "InitialDialogFocus",
  { args: {} },
  (node: HTMLElement) =>
    Stream.callback<never>(() =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const popup = node.closest('[role="dialog"]');
          const listening = new AbortController();

          popup?.addEventListener(
            "focusin",
            ({ target }) => {
              if (target === node || target === popup) return;

              node.removeAttribute("autofocus");
              listening.abort();
            },
            { signal: listening.signal },
          );

          return listening;
        }),
        (listening) => Effect.sync(() => listening.abort()),
      ),
    ),
);

export type DialogPanelOptions<M, RC, RA> = {
  readonly key?: string | undefined;
  readonly title: string;
  readonly titleRef?: Parameters<Html.H<M>["h2"]["ref"]>[0] | undefined;
  readonly description?: DialogDescription | undefined;
  /** Puts initial focus on the title, for a panel that is read rather than filled in. */
  readonly focusTitle?: boolean | undefined;
  readonly onSubmit?: M | undefined;
  readonly children: ReadonlyArray<View.Input<M, RC>>;
  readonly actions: ReadonlyArray<View.Input<M, RA>>;
  /**
   * On a very short screen the actions scroll with the content, and a focused
   * field keeps its hint and error in view.
   */
  readonly actionsScrollWhenShort?: boolean | undefined;
};

export const DialogPanel = <M, RC = never, RA = never>(
  h: Html.H<M>,
  parts: OverlayParts,
  options: DialogPanelOptions<M, RC, RA>,
) => {
  const { actions, children, description, key, onSubmit, title } = options;
  const instant = isInstant(parts) ? "" : undefined;

  const titleElement = h.h2.class(
    "m-0 rounded-inner font-serif text-subtitle font-heading wrap-anywhere focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
  );

  const heading =
    options.titleRef === undefined
      ? titleElement
      : titleElement.ref(options.titleRef).attr("tabindex", "-1");

  const header = h.div
    .class(
      "fd-dialog-header flex-none px-5 pt-5 pb-3 data-pinned:sticky data-pinned:top-0 data-pinned:z-1 data-pinned:bg-surface",
    )
    .children(
      parts
        .title(
          options.focusTitle === true
            ? parts.initialFocus(heading.attr("tabindex", "-1").onMount(InitialDialogFocus()))
            : heading,
        )
        .children(title),
    );

  const scrolls = options.actionsScrollWhenShort === true;

  const details = [
    description !== undefined &&
      parts
        .description(h.p.class("m-0 text-muted wrap-anywhere"))
        .children(...descriptionText(h, description)),
    ...children,
  ];

  const reading = h.div
    .class(
      `fd-dialog-body flex min-h-0 flex-col overflow-y-auto overscroll-contain scroll-py-3 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus ${scrolls ? "" : "gap-3 px-5 wrap-break-word"}`,
    )
    .onMount(TrackOverlayScroll())
    .children(
      ...(scrolls
        ? [
            header,
            h.div
              .class("fd-dialog-content flex flex-none flex-col gap-3 px-5 pt-1.5 wrap-break-word")
              .children(...details),
          ]
        : details),
    );

  const content = [
    !scrolls && header,
    reading,
    h.div
      .class(
        "fd-dialog-footer flex flex-none flex-wrap justify-end gap-related px-5 pt-3 max-sm:*:min-w-fit max-sm:*:flex-1 max-sm:*:basis-0",
      )
      .children(...actions),
  ];

  const frame = scrolls ? "fd-dialog-frame m-0 flex min-h-0 flex-col" : "m-0 flex min-h-0 flex-col";

  return parts.portal(h.div)?.children(
    parts.backdrop(
      h.div.class(`${overlayBackdrop} active:cursor-default`).attr("data-instant", instant),
    ),
    parts.viewport(h.div.class(dialogViewport).onMount(TrackOverlayKeyboard())).children(
      parts.popup(h.div.class(dialogPopup).attr("data-instant", instant)).children(
        onSubmit === undefined
          ? scrolls
            ? h.div
                .class(frame)
                .onMount(RevealDialogField())
                .children(...content)
            : h.div.class(frame).children(...content)
          : Form(h, {
              key,
              onEmit: { Submitted: () => onSubmit },
              view: (form) => {
                const root = form.root(h.form.class(frame));

                return (scrolls ? root.onMount(RevealDialogField()) : root).children(...content);
              },
            }),
      ),
    ),
  );
};
