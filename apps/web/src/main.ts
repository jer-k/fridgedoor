import "./components/ui/theme.css";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { App } from "./app.ts";
import { AppRoute } from "./routes.ts";
import "./styles.css";

/**
 * Safari before 27.3 has no `Temporal`, which Today, Calendar and Meals need. Only browsers
 * without it download the fallback, before the first page draws. If that fails, the
 * other pages still work.
 */
const loadTemporal = Effect.tryPromise(async () => {
  if (!("Temporal" in globalThis)) await import("temporal-polyfill/global");
}).pipe(Effect.ignore);

const Main = BrowserHost.mount(App, Router.props(AppRoute), document.getElementById("app")!).pipe(
  Layer.provide([FetchHttpClient.layer, BrowserRouter.layer({ routes: AppRoute })]),
);

loadTemporal.pipe(Effect.andThen(Layer.launch(Main)), Effect.runFork);
