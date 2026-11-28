import { BrowserHost } from "@effect/ui/html";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { App } from "./app.ts";
import "./styles.css";

const Main = BrowserHost.mount(App, {}, document.getElementById("app")!).pipe(
  Layer.provide(FetchHttpClient.layer),
);

Layer.launch(Main).pipe(Effect.runFork);
