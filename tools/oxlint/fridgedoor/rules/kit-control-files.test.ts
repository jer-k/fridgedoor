import { describe, it } from "vitest";

import { kitControlFiles } from "../../../../oxlint.config.ts";
import { expectListedFilesToViolate } from "./listed-files.ts";

describe("files still allowed to import kit controls", () => {
  it("all exist and still need the exception", () => {
    expectListedFilesToViolate("fridgedoor/no-kit-controls", kitControlFiles);
  });
});
