import { Case } from "effect/ui/testing";
import { FirstRunNoDeps } from "#components/first-run";

export const FirstRunCases = Case.make(FirstRunNoDeps, {
  "empty-household": { props: { settingsHref: "/settings" } },
  "alongside-tasks": { props: { settingsHref: "/settings", alongsideTasks: true } },
  wall: { props: { settingsHref: "/settings?density=wall" } },
});
