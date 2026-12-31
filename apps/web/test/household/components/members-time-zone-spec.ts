import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";

const directory = new URL(
  "../../../../../.agents/skills/verify-members-time-zone/",
  import.meta.url,
);

export async function conformHousehold(root: "Members" | "TimeZone", trace: Observation[]) {
  await init();

  return conform({
    root,
    modules: { [root]: readFileSync(new URL(`${root}.tla`, directory), "utf8") },
    config: readFileSync(new URL(`${root}.cfg`, directory), "utf8"),
    trace,
  });
}
