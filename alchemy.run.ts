import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "fridgedoor-workbench",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;

    const site = yield* Cloudflare.Website.StaticSite("workbench", {
      name:
        stage === "prod"
          ? "fridgedoor-workbench"
          : `fridgedoor-workbench-${stage.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-")}`,
      command: "pnpm build:workbench",
      outdir: "apps/web/dist-workbench",
      assets: { notFoundHandling: "single-page-application" },
    });

    return { url: site.url };
  }),
);
