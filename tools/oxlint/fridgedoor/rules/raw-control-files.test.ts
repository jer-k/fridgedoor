import { describe, it } from "vitest";

import { rawControlFiles } from "../../../../oxlint.config.ts";
import { expectListedFilesToViolate } from "./listed-files.ts";

describe("files still allowed to draw raw controls", () => {
  it("all exist and still need the exception", () => {
    expectListedFilesToViolate("fridgedoor/no-raw-controls", rawControlFiles);
  });
});
