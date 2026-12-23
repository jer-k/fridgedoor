import "./components/ui/theme.css";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { App } from "./app.ts";
import { AppRoute } from "./routes.ts";
import "./styles.css";

const Main = BrowserHost.mount(App, Router.props(AppRoute), document.getElementById("app")!).pipe(
  Layer.provide([FetchHttpClient.layer, BrowserRouter.layer({ routes: AppRoute })]),
);

Layer.launch(Main).pipe(Effect.runFork);
