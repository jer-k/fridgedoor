import { dragSchedule } from "./grid.ts";
import { Redacted, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { verifyAgenda } from "./agenda.ts";
import { readPins, validatedPin } from "./config.ts";
import { roundTrip } from "./roundtrip.ts";

const approval = Schema.fromJsonString(
  Schema.Struct({
    action: Schema.Literals([
      "create-edit-delete-one-test-event",
      "timed-series-march-2025",
      "all-day-series-march-2025",
    ]),
    linkId: Schema.String.check(Schema.isNonEmpty()),
    clientId: Schema.String.check(Schema.isNonEmpty()),
    clientSecret: Schema.String.check(Schema.isNonEmpty()),
  }),
);

async function main() {
  const directory = process.env["FRIDGEDOOR_GOOGLE_TRIAL"];

  if (!directory || !isAbsolute(directory) || process.argv.length !== 2 || process.env["CI"])
    throw new Error("Private use only");
  process.umask(0o077);
  const config = await readPins(directory);

  const revision = await readFile(
    new URL("../../apps/server/test/calendar-verification/revision.txt", import.meta.url),
    "utf8",
  );

  if (config.approvedBuild !== revision.trim()) throw new Error("Unapproved build");
  const { pin } = validatedPin(config, "verify-google");
  const database = join(directory, "household.db");
  const settings = join(directory, "write-approval.json");

  for (const path of [database, settings]) {
    const s = await lstat(path);

    if (
      !s.isFile() ||
      s.size === 0 ||
      s.nlink !== 1 ||
      s.uid !== process.getuid?.() ||
      (s.mode & 0o777) !== 0o600
    )
      throw new Error("Expected a private file");
  }

  const { action, linkId, clientId, clientSecret } = Schema.decodeSync(approval, {
    onExcessProperty: "error",
  })(await readFile(settings, "utf8"));

  const report = await roundTrip({
    directory,
    database,
    clientId,
    clientSecret: Redacted.make(clientSecret),
    pin: { ...pin, linkId },
    transport: FetchHttpClient.layer,
    ...(
      {
        "create-edit-delete-one-test-event": { grid: dragSchedule },
        "timed-series-march-2025": { series: "timed" },
        "all-day-series-march-2025": { series: "all-day" },
      } as const
    )[action],
    agenda: verifyAgenda,
  });

  process.stdout.write(JSON.stringify(report) + "\n");

  if (report.status !== "passed") process.exitCode = 1;
}

main().catch(() => {
  process.stderr.write("Private Google trial refused. Check local configuration and approval.\n");
  process.exitCode = 1;
});
