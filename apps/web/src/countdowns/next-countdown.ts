import type { Countdown } from "@fridgedoor/domain/countdowns";
import type { Html } from "effect/ui/html";

export function NextCountdown<M>(
  h: Html.H<M>,
  countdowns: ReadonlyArray<Countdown>,
  day: string,
  locale: string,
) {
  const next = countdowns.find(({ date }) => date >= day);

  if (next === undefined) return null;

  const days = Temporal.PlainDate.from(day).until(Temporal.PlainDate.from(next.date)).days;
  const headingId = h.id("next-countdown-heading");

  return h.section
    .key("countdown")
    .class("today-countdown")
    .attr("aria-labelledby", headingId)
    .children(
      h.h2.attr("id", headingId).children("Countdown"),
      h.p.class("today-countdown-name").attr("dir", "auto").children(next.name),
      h.time
        .class("today-countdown-days")
        .attr("datetime", next.date)
        .children(
          days === 0
            ? "Today"
            : new Intl.NumberFormat(locale, { style: "unit", unit: "day" }).format(days),
        ),
    );
}
