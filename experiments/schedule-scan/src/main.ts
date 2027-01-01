import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { Playground } from "./playground.ts";
import { sampleSchedule } from "./photo.ts";
import { interruptedStage } from "./scan-interruption.ts";
import "./styles.css";

const gpu = await navigator.gpu?.requestAdapter().catch(() => null);

BrowserHost.mount(
  Playground,
  { sample: sampleSchedule(), gpu: !!gpu, interrupted: interruptedStage() },
  document.getElementById("app")!,
).pipe(Layer.launch, Effect.runFork);
