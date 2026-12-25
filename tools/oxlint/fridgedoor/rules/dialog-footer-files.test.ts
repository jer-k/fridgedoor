import { describe, it } from "vitest";

import { dialogFooterFiles } from "../../../../oxlint.config.ts";
import { expectListedFilesToViolate } from "./listed-files.ts";

describe("files still allowed to have extra dialog footer buttons", () => {
  it("all exist and still need the exception", () => {
    expectListedFilesToViolate("fridgedoor/dialog-footer-buttons", dialogFooterFiles);
  });
});
