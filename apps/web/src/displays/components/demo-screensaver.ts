import { DisplayId, DisplayVersion } from "@fridgedoor/domain/displays";
import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import orchard from "../../today/components/orchard-landscape.svg?url";
import desert from "./demo-photos/desert-at-dusk.jpg";
import lake from "./demo-photos/lake-at-dawn.jpg";
import { PlayAlbum } from "#photos/components/wall-playback";
import { PlayPrivatePhotos } from "./private-photo-playback.ts";
import "./demo-screensaver.css";

const slides = [
  { src: lake, position: "36% center", alt: "A still lake beneath pink dawn light" },
  { src: desert, position: "73% center", alt: "Warm sunset over layers of desert hills" },
  {
    src: `${orchard}#panorama`,
    position: "77% center",
    alt: "An orchard with fruit trees and a winding path",
  },
] as const;

const Message = UiSchema.TaggedEnum({ ElapsedSlideTime: {} });

const focusBeforeScreensaver = new WeakMap<Element, () => HTMLElement | null>();

/** Remember focus before the shell makes the household page inert. */
export function rememberScreensaverFocus(document: Document) {
  const app = document.querySelector(".app");

  if (app === null) return;

  const focused = document.activeElement;

  if (focused instanceof HTMLElement && app.contains(focused)) {
    const panelId = focused.closest("[data-screensaver-return]")?.id;
    focusBeforeScreensaver.set(app, () =>
      focused.isConnected || !panelId ? focused : document.getElementById(panelId),
    );
  } else {
    focusBeforeScreensaver.delete(app);
  }
}

/**
 * A peer can remove the slideshow mid-press. Keep ownership of just those
 * keys on the wall shell until release, even after keyboard focus returns.
 */
export const CaptureScreensaverKeys = Mount.makeStream(
  "CaptureScreensaverKeys",
  {},
  (shell: HTMLDivElement) =>
    Stream.callback<void>((queue) =>
      Effect.callback<never>((_, signal) => {
        const target = shell.ownerDocument.defaultView;

        if (target === null) return;

        const held = new Set<string>();

        const capture = (event: KeyboardEvent) => {
          const key = event.code || event.key;
          const released = event.type === "keyup";
          const showing = shell.querySelector(":scope > .demo-screensaver") !== null;

          if (!released && !event.repeat) held.delete(key);

          if (!showing && !held.has(key)) return;

          event.preventDefault();
          event.stopImmediatePropagation();

          if (released) {
            held.delete(key);

            if (showing) Queue.offerUnsafe(queue, undefined);
          } else {
            held.add(key);
          }
        };

        const options = { capture: true, signal };

        target.addEventListener("keydown", capture, options);
        target.addEventListener("keyup", capture, options);
        target.addEventListener("blur", () => held.clear(), { signal });
      }),
    ),
);

/**
 * Cancel the native click at touchstart
 * because a peer or timer can remove the overlay before the finger lifts.
 */
export const CaptureScreensaverWake = Mount.makeStream(
  "CaptureScreensaverWake",
  {},
  (button: HTMLButtonElement) =>
    Stream.callback<void>(
      Effect.fnUntraced(function* (queue) {
        const target = button.ownerDocument.defaultView;

        if (target === null) return;

        const app = button.closest(".demo-screensaver")?.parentElement?.querySelector(".app");
        const restore = app ? focusBeforeScreensaver.get(app) : undefined;

        if (app) focusBeforeScreensaver.delete(app);

        const touch = (event: TouchEvent) => {
          event.preventDefault();

          if (event.type === "touchend" && event.touches.length === 0)
            Queue.offerUnsafe(queue, undefined);
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            button.addEventListener("touchstart", touch, { passive: false });
            button.addEventListener("touchend", touch, { passive: false });
            button.focus({ preventScroll: true });
          }),
          () =>
            Effect.sync(() => {
              button.removeEventListener("touchstart", touch);
              button.removeEventListener("touchend", touch);

              if (restore === undefined) return;

              target.queueMicrotask(() => {
                const { activeElement, body } = button.ownerDocument;
                const previous = restore();

                if (
                  (activeElement === body || activeElement === button) &&
                  previous?.isConnected &&
                  previous.closest("[inert]") === null
                )
                  previous.focus({ preventScroll: true });
              });
            }),
        );
      }),
    ),
);

export const DemoScreensaver = Html.component({
  name: "DemoScreensaver",
  props: Schema.Struct({
    slideSeconds: Schema.Int.check(Schema.isGreaterThan(0)),
    display: Schema.optionalKey(Schema.Struct({ id: DisplayId, version: DisplayVersion })),
  }),
  slots: ["wake"],
  model: Schema.Struct({ index: Schema.Natural }),
  message: Message,
  restore: false,
}).make({
  init: () => ({ index: 0 }),
  subscriptions: ({ props }) => [
    Subscription.make("RotateDemoImage", props.slideSeconds, (seconds) =>
      Stream.fromEffectRepeat(Effect.sleep(seconds * 1000)).pipe(
        Stream.as(Message.ElapsedSlideTime()),
      ),
    ),
  ],
  update: {
    ElapsedSlideTime: ($) => $.evolve({ index: ($.model.index + 1) % slides.length }),
  },
  view: (h, { index }) =>
    h.section
      .class("demo-screensaver")
      .attr("aria-label", "Photo screensaver")
      .children(
        slides.map(({ src, alt, position }, slide) =>
          h.img.style({ objectPosition: position }).attrs({
            src,
            alt,
            hidden: slide === index ? undefined : "",
          }),
        ),
        h.props.display &&
          h.canvas
            .class("private-photo-slide")
            .attrs({ hidden: "", role: "img", "aria-label": "Private photo" })
            .onMount(PlayPrivatePhotos({ ...h.props.display, slideSeconds: h.props.slideSeconds })),
        h.props.display &&
          h.canvas
            .class("household-photo-slide")
            .attrs({ hidden: "", role: "img", "aria-label": "Household album" })
            .onMount(PlayAlbum({ ...h.props.display, slideSeconds: h.props.slideSeconds })),
        h.slots.wake,
      ),
});
