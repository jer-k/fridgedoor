import { Schema } from "effect";
import { readFile } from "node:fs/promises";
import { verifyAgenda } from "./agenda.ts";
import { Build, Job, pinsDirectory, readPins } from "./config.ts";
import { runVerification } from "./run.ts";

const isJob = Schema.is(Job);

const job = process.argv[2];

async function approvedPins() {
  const marker = new URL(
    "../../apps/server/test/calendar-verification/revision.txt",
    import.meta.url,
  );

  const built = Schema.decodeSync(Build)((await readFile(marker, "utf8")).trim());
  const config = await readPins(pinsDirectory);

  if (config.approvedBuild !== built) throw new Error("Unapproved runner build");

  return config;
}

if (process.send && process.argv.length === 3 && isJob(job)) {
  const report = await runVerification(job, {
    directory: pinsDirectory,
    load: approvedPins,
    agenda: verifyAgenda,
  });

  process.send(report);
  process.disconnect?.();
} else {
  process.exitCode = 1;
}
