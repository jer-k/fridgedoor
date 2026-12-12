import {
  FlipClockDef,
  type FlipClockProps,
  flipClockBehavior,
  formatKey,
} from "./flip-clock-state.ts";

export { FlipClockProps } from "./flip-clock-state.ts";

function clockLocale(locale: string | undefined) {
  try {
    return Intl.getCanonicalLocales(locale);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;

    return undefined;
  }
}

function timeFormatter({ locale, timeZone, hour12, showSeconds }: FlipClockProps) {
  const locales = clockLocale(locale);

  const options: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    second: showSeconds ? "2-digit" : undefined,
    hour12: hour12 ? true : undefined,
    hourCycle: hour12 === false ? "h23" : undefined,
  };

  try {
    return new Intl.DateTimeFormat(locales, { ...options, timeZone });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;

    return new Intl.DateTimeFormat(locales, options);
  }
}

function timeSegments(formatter: Intl.DateTimeFormat, timestamp: number) {
  return formatter.formatToParts(timestamp).flatMap(({ type, value }, partIndex) => {
    const digit = type === "hour" || type === "minute" || type === "second";

    return (digit ? Array.from(value) : [value]).map((value, index) => ({
      slot: `${partIndex}:${index}`,
      type,
      value,
      digit,
    }));
  });
}

/**
 * Headless wall clock with localized text and visibility-scoped updates.
 * Place the keyed segment parts under `root`. Put each digit's text inside
 * the `value` part for CSS flips. `previous` exposes outgoing digits for
 * custom transitions, and `text` gives the full reading.
 */
export const FlipClockNoDeps = FlipClockDef.make({
  ...flipClockBehavior,
  parts: (p, { now, previous, reducedMotion, format }) => {
    const formatter = timeFormatter(p.props);
    const segments = now === null ? [] : timeSegments(formatter, now);

    const previousSegments =
      previous === null || reducedMotion || format !== formatKey(p.props)
        ? []
        : timeSegments(formatter, previous);

    const text = segments.map(({ value }) => value).join("");

    return {
      text,
      root: p.part(["div", "span"], (b) =>
        b.attrs({
          role: "timer",
          "aria-label": p.props.label && text ? `${p.props.label}, ${text}` : p.props.label || text,
          "aria-live": "off",
          "data-part": "root",
          "data-flip-clock-root": "",
          dir: "ltr",
        }),
      ),
      value: p.part("span", (b) => b.attrs({ "data-part": "value", "aria-hidden": "true" })),
      segments: segments.map(({ slot, type, value, digit }, index) => {
        const old = previousSegments[index];
        const from = digit && old?.type === type && old.value !== value ? old.value : undefined;
        const partName = digit ? "digit" : type === "dayPeriod" ? "day-period" : "literal";

        return {
          key: `${slot}:${value}`,
          type: partName,
          value,
          previous: from,
          part: p.part("span", (b) =>
            b.attrs({
              "aria-hidden": "true",
              "data-part": partName,
              "data-from": from,
            }),
          ),
        };
      }),
    };
  },
});

/** FlipClock with no application Layers required. */
export const FlipClock = FlipClockNoDeps;
