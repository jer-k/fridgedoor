import { Clock, Effect } from "effect";
import { ReminderService } from "../reminders/service.ts";
import type { Sender } from "./provider.ts";
import { PushStore } from "./store.ts";

export const dispatchReminders = Effect.fnUntraced(function* (sender: Sender) {
  const store = yield* PushStore;
  const reminders = yield* ReminderService;
  const rows = yield* store.subscriptions(sender.publicKey);
  yield* Effect.forEach(
    rows,
    (row) =>
      Effect.gen(function* () {
        const { items } = yield* reminders.list(row.display_id, row.push_zone);

        if (!items.length) return;
        const subscription = yield* store.decode(row.push_subscription);

        const byKey = new Map(
          items.map((item) => [item.reminderId + "/" + (item.version ?? ""), item]),
        );

        const claimed = yield* store.claim(row, [...byKey.keys()]);

        if (!claimed.length) return;
        const now = yield* Clock.currentTimeMillis;
        const kinds = new Set<string>();
        let ttl = 60;

        for (const key of claimed) {
          const item = byKey.get(key);

          if (!item) continue;

          const seconds =
            item.expiresAt === null ? 60 : Math.floor((Date.parse(item.expiresAt) - now) / 1000);

          if (seconds < 1) continue;
          ttl = Math.min(ttl, seconds);
          kinds.add(item.kind === "chore" ? "tasks" : "calendar");
        }

        if (!kinds.size) return;
        const kind = kinds.size > 1 ? "reminders" : kinds.has("tasks") ? "tasks" : "calendar";
        const result = yield* sender.send(subscription, kind, ttl);

        if (result === "expired") yield* store.disable(row.link_id, row.push_revision);

        if (result === "accepted") yield* store.accepted(row.link_id, claimed);
      }).pipe(
        Effect.catchCause(() => Effect.logWarning("Could not check a display for push reminders")),
      ),
    { concurrency: 2, discard: true },
  );
});
