import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

import { storybookStage } from "./apps/web/src/storybook-stage.ts";

export default Alchemy.Stack(
  "fridgedoor-storybook",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const routing = storybookStage(stage);

    if (!routing) {
      return yield* Effect.die(
        "Use a lowercase Storybook Preview name starting with a letter and ending with a letter or digit, up to 42 characters",
      );
    }

    const worker = yield* Cloudflare.Worker("storybook", {
      ...routing,
      assets: {
        directory: "./apps/web/build/storybook-static",
        notFoundHandling: "none",
      },
    });

    return { url: worker.url };
  }),
);
