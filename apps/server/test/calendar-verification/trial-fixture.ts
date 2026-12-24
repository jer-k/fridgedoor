import {
  fakeClientId,
  fakeClientSecret,
  makeFakeGoogle,
  timed,
} from "@fridgedoor/calendar/testing/google";
import { GoogleAccount } from "@fridgedoor/domain/google";
import { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Redacted } from "effect";
import { join } from "node:path";
import { trialApp } from "./google-trial.ts";

export async function trialFixture(directory: string) {
  const fake = makeFakeGoogle();
  const remoteId = "practice@example.test";
  const calendarId = "practice";
  const timeZone = "America/Los_Angeles";

  const occurrence = {
    uid: "fixture",
    title: "Original practice event",
    startInstant: "2025-03-09T20:00:00Z",
    timeZone,
  };

  fake.addCalendar("owner@example.test", { timeZone, primary: true });
  fake.addCalendar(remoteId, { timeZone, primary: false });
  fake.putEvent(remoteId, {
    id: occurrence.uid,
    iCalUID: occurrence.uid,
    summary: occurrence.title,
    start: timed(occurrence.startInstant, timeZone),
    end: timed("2025-03-09T20:30:00Z", timeZone),
  });

  const options = {
    directory,
    database: join(directory, "household.db"),
    clientId: fakeClientId,
    clientSecret: fakeClientSecret,
    transport: fake.layer,
  };

  const app = trialApp(options);

  try {
    const account = await app.api("/api/google/accounts", GoogleAccount, "POST", {
      refreshToken: Redacted.value(fake.issueRefreshToken()),
    });

    const link = await app.api("/api/calendars", StoredCalendar, "POST", {
      value: { id: calendarId, name: "Practice", colour: "#123456", timeZone },
      source: "google",
      enabled: false,
      ownerId: null,
      google: { accountId: account.id, calendarId: remoteId },
    });

    if (!link.googleLinkId) throw new Error("Missing link");

    return {
      fake,
      options: {
        ...options,
        pin: {
          calendarId,
          remoteId,
          accountId: account.id,
          accountUpdatedAt: account.updatedAt,
          linkId: link.googleLinkId,
          occurrence,
        },
      },
    };
  } finally {
    await app.dispose();
  }
}
