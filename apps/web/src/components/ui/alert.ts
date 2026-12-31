import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconGlyph } from "./icon.ts";
import { circleAlert } from "./icons/circle-alert.ts";
import { circleCheck } from "./icons/circle-check.ts";
import { info } from "./icons/info.ts";
import { triangleAlert } from "./icons/triangle-alert.ts";

const tones = {
  info: { icon: info, name: "Info", surface: "bg-fill", strong: "text-ink" },
  success: {
    icon: circleCheck,
    name: "Success",
    surface: "bg-accent-surface",
    strong: "text-accent",
  },
  warning: {
    icon: triangleAlert,
    name: "Warning",
    surface: "bg-warning-surface",
    strong: "text-warning",
  },
  danger: { icon: circleAlert, name: "Error", surface: "bg-danger-surface", strong: "text-danger" },
} satisfies Record<string, { icon: IconGlyph; name: string; surface: string; strong: string }>;

export type AlertTone = keyof typeof tones;

export const alertTones: ReadonlyArray<AlertTone> = ["info", "success", "warning", "danger"];

export type AlertOptions<M, R> = {
  readonly tone?: AlertTone | undefined;
  readonly title?: string | undefined;
  /**
   * One control that acts on the message, such as a "Try again" Button. Use the
   * secondary variant, since a quiet one looks out of line under the text.
   */
  readonly action?: View.Element<M, R> | undefined;
} & (
  | {
      /**
       * For an alert about something that just happened. It takes `role="alert"`
       * when `tone` is `danger` and `role="status"` otherwise.
       */
      readonly live: true;
      /**
       * Leave it out until there is something to say. The alert then draws only
       * an empty live region, which takes no room.
       */
      readonly message?: string | undefined;
    }
  | {
      readonly live?: false | undefined;
      readonly message: string;
    }
);

/**
 * A message that stays in the page, next to what it is about. Use a toast for
 * a passing message.
 *
 * Leave `live` off for an alert that is there when the page loads. With `live`,
 * draw the alert all the time and pass `message` only once there is one:
 * screen readers announce changes to a live region reliably only when the
 * region was already in the page, above all for `role="status"`.
 *
 * ```ts
 * Alert(h, { tone: "danger", live: true, message: model.saveError });
 * ```
 *
 * The live region holds the icon, title and message, and not the action, so
 * an announcement is only the news.
 */
export const Alert = <M, R = never>(
  h: Html.H<M>,
  options: AlertOptions<M, R>,
): View.Element<M, R> => {
  const { action, message, title } = options;
  const tone = tones[options.tone ?? "info"];
  const empty = message === undefined;
  const role = tone === tones.danger ? "alert" : "status";

  return View.build(
    h.div.class(
      empty
        ? "sr-only"
        : `box-border m-0 min-w-0 max-w-full rounded-control p-3 text-start font-sans text-body font-normal text-ink wrap-anywhere ${tone.surface}`,
    ),
    [
      h.div.class("flex flex-wrap items-center justify-end gap-x-3 gap-y-2").children(
        h.div
          .class("grid min-w-0 grow basis-48 grid-flow-col justify-start gap-x-3")
          .attr("role", options.live === true ? role : undefined)
          .children(
            !empty && [
              h.span
                .class(`flex h-lh items-center ${tone.strong}`)
                .children(Icon(h, { icon: tone.icon, label: tone.name })),
              h.div
                .class("min-w-0")
                .children(
                  title !== undefined &&
                    h.span.class(`block font-semibold ${tone.strong}`).children(title),
                  h.span.class("block").children(message),
                ),
            ],
          ),
        !empty && action !== undefined && h.div.class("flex min-w-0 max-w-full").children(action),
      ),
    ],
  );
};
