import { Case } from "effect/ui/testing";
import { FirstRunNoDeps } from "../../src/components/first-run.ts";

export const FirstRunCases = Case.make(FirstRunNoDeps, {
  "empty-household": { props: { settingsHref: "/settings" } },
  wall: { props: { settingsHref: "/settings?density=wall" } },
});
