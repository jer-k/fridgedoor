import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "fridgedoor-workbench",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* () {
    const site = yield* Cloudflare.Website.StaticSite("workbench", {
      command: "pnpm build:workbench",
      outdir: "apps/web/dist-workbench",
      assets: { notFoundHandling: "single-page-application" },
    });

    return { url: site.url };
  }),
);
