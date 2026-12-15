import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer } from "effect";
import { mcpStage } from "./apps/mcp/src/worker-stage.ts";
import { appStage } from "./apps/server/src/cloudflare/app-stage.ts";

const state = Layer.unwrap(
  Effect.map(Alchemy.AlchemyContext, ({ dev }) =>
    dev ? Alchemy.localState() : Cloudflare.state(),
  ),
);

export default Alchemy.Stack(
  "fridgedoor-mcp",
  { providers: Cloudflare.providers(), state },
  Effect.gen(function* () {
    const { stage } = yield* Alchemy.Stack;
    const { dev } = yield* Alchemy.AlchemyContext;
    const routing = mcpStage(stage, dev);
    const target = appStage(stage, dev);

    if (!routing || !target) {
      return yield* Effect.die("Use the main stage or a Preview stage named pr-N");
    }

    const port = yield* Config.Port("FRIDGEDOOR_MCP_DEV_PORT").pipe(Config.withDefault(1338));

    const apiUrl = dev
      ? yield* Config.String("FRIDGEDOOR_API_URL").pipe(Config.withDefault("http://127.0.0.1:1337"))
      : yield* Config.String("CLOUDFLARE_WORKERS_SUBDOMAIN").pipe(
          Config.map((subdomain) => {
            const appName = target.preview
              ? `${target.preview.name}-${target.preview.of}`
              : target.name;

            return `https://${appName}.${subdomain}.workers.dev`;
          }),
        );

    const worker = yield* Cloudflare.Worker("mcp", {
      ...routing,
      main: "./apps/mcp/src/worker.ts",
      dev: { host: "127.0.0.1", port, strictPort: true },
      compatibility: {
        date: "2026-10-26",
        flags: ["nodejs_compat", "enable_request_signal", "global_fetch_strictly_public"],
      },
      observability: { enabled: false },
      env: { FRIDGEDOOR_API_URL: apiUrl },
    });

    return { url: worker.url };
  }),
);
