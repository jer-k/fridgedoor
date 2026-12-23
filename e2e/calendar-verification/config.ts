import { Schema } from "effect";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";

export const pinsDirectory = "/var/lib/fridgedoor-calendar-verification";

export const jobs = ["verify-google", "verify-icloud"] as const;

export const Job = Schema.Literals(jobs);

export type Job = typeof Job.Type;

export const Build = Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}$/));

const Identifier = Schema.String.check(Schema.isPattern(/^[\w@][\w@.+:\x20-]{0,255}$/u));

const Pin = Schema.Struct({
  calendarId: Identifier,
  accountId: Identifier,
  accountUpdatedAt: Schema.String.check(Schema.isMaxLength(40)),
  remoteId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
  occurrence: Schema.Struct({
    uid: Identifier,
    title: Schema.String.check(Schema.isPattern(/^[^\p{Cc}]{1,128}$/u)),
    startInstant: Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)),
    timeZone: Schema.String.check(Schema.isPattern(/^[\w+\-/]{1,64}$/)),
  }),
});

const Configuration = Schema.Struct({
  origin: Schema.String.check(Schema.isPattern(/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/)),
  approvedBuild: Build,
  jobs: Schema.Struct({
    "verify-google": Schema.optionalKey(Pin),
    "verify-icloud": Schema.optionalKey(Pin),
  }),
});

export const decodeConfig = Schema.decodeUnknownSync(Configuration, { onExcessProperty: "error" });

export type Configuration = typeof Configuration.Type;

export type Pin = typeof Pin.Type;

export function validatedPin(config: Configuration, job: Job) {
  if (new URL(config.origin).origin !== config.origin)
    throw new Error("Expected a canonical loopback origin");
  const pin = config.jobs[job];

  if (!pin) throw new Error("Job is not provisioned");

  Temporal.Instant.from(pin.accountUpdatedAt);
  const occurrence = Temporal.Instant.from(pin.occurrence.startInstant);
  const date = occurrence.toZonedDateTimeISO(pin.occurrence.timeZone).toPlainDate();

  if (job === "verify-icloud") {
    const url = new URL(pin.remoteId);

    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".icloud.com") ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.href !== pin.remoteId
    )
      throw new Error("Expected an iCloud calendar collection");
  }

  return { pin, date };
}

const maxConfigBytes = 8192;

export async function readPins(directory: string): Promise<Configuration> {
  const owner = process.getuid?.();
  const directoryInfo = await lstat(directory);

  if (
    !directoryInfo.isDirectory() ||
    owner !== directoryInfo.uid ||
    (directoryInfo.mode & 0o777) !== 0o700
  ) {
    throw new Error("Expected a private pins directory");
  }

  const file = await open(
    join(directory, "config.json"),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );

  try {
    const info = await file.stat();

    if (!info.isFile() || info.uid !== owner || (info.mode & 0o777) !== 0o600 || info.nlink !== 1) {
      throw new Error("Expected a private config file");
    }

    const buffer = Buffer.alloc(maxConfigBytes + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);

    if (bytesRead > maxConfigBytes || bytesRead !== info.size)
      throw new Error("Invalid configuration size");

    return decodeConfig(JSON.parse(buffer.toString("utf8", 0, bytesRead)));
  } finally {
    await file.close();
  }
}
