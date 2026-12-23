import {
  remoteCalDavHref,
  remoteGoogleId,
  timeZone,
  titles,
} from "../../apps/server/test/calendar-harness/scenario.ts";
import type { Configuration, Job, Pin } from "./config.ts";

export const build = "a".repeat(40);

export const updatedAt = "2026-01-01T00:00:00Z";

export function configFor(origin: string, job: Job, details: Partial<Pin> = {}): Configuration {
  return {
    origin,
    approvedBuild: build,
    jobs: {
      [job]: {
        calendarId: "verification-fixture",
        accountId: "account-fixture",
        accountUpdatedAt: updatedAt,
        remoteId: job === "verify-google" ? remoteGoogleId : remoteCalDavHref,
        occurrence: {
          uid: "rehearsal",
          title: titles.series,
          startInstant: "2026-03-01T16:00:00Z",
          timeZone,
        },
        ...details,
      },
    },
  };
}
