---
name: verify-calendar
description: Model-check calendar permissions, Google two-way sync, local and remote series edits, occurrence windows and SQL mirror updates. Use when changing calendar access, event mutations, exceptions, recurrence expansion, provider refreshes or their persistence.
---

# Verify calendar changes

Start from the repository root. Read the changed handlers and the corresponding
calendar library functions. Check that each input, guard and outcome still
matches the actions below. The models share no production transition code.
For polling and rescheduling use `verify-sync-scheduler` as well. For changes
to the protected admin gate also use `verify-admin-access`.

## Run the checks

```sh
pnpm exec vitest run apps/server/test/calendar-verification packages/calendar/test/edits.test.ts packages/calendar/test/sql
pnpm exec everystate -json -config .agents/skills/verify-calendar/Delivery.cfg .agents/skills/verify-calendar/Delivery.tla
E2E_SUITE=calendar pnpm verify --workers=2
```

The Vitest suite checks all five specifications and requires every search
queue to drain. The individual command shows the state counts for one model.
Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to also replay
the SQL histories there. Follow [provider testing](../../../docs/calendar-provider-testing.md)
for the separate PostgreSQL browser run. These checks require no credentials
or live accounts. Keep the [supervised trial](../../../docs/google-roundtrip.md)
out of routine tests.

## Verification results

All five searches exhausted their queues. Each injected fault produced a
counterexample for its intended property. The counts describe these bounds
and can change when the model changes.

| Model     | Distinct states | Injected faults |
| --------- | --------------: | --------------: |
| Access    |              47 |              10 |
| Delivery  |              44 |               7 |
| Series    |             714 |               7 |
| Following |              49 |               5 |
| Mirror    |             191 |               6 |

The replay tests compare model transitions with HTTP responses, the fake
provider, recurrence expansion and SQL records. Each trace also has a
deliberately corrupted observation that must fail at the expected step.

## Check the boundaries

- **Access** covers two Google links and up to three grant changes between
  reconnects. Rejected revocations leave existing permissions intact. Grant or revoke under protected administration, rotate the
  reviewed link, isolate its sibling and revoke both on reconnect. Publishing
  needs a current target, a grant, provider role and scope. Freshness and
  eligibility are abstract inputs. The API tests also check the positive
  secondary-calendar marker and reject a shared primary with writer access.
- **Delivery** covers one request ID, an insert, an edit, a peer edit and
  deletion. Only a matching receipt may confirm a retry. Keep uncertainty
  through a rejected retry and a lost deletion reply until refresh. Both the reviewed revision and provider ETag
  must agree before changing an event. Convergence assumes finite changes
  and weak fairness of a successful refresh. It makes no promise about
  outages, polling latency or retries after the editor closes.
- **Series** covers three original slots and up to three revisions.
  Move, resize or cancel the intended slot, reject stale edits and preserve
  exceptions on unsafe master changes. Query half-open windows with no
  duplicates or revived cancellations. Replay the spring Pacific offset
  change using the original UTC key and both neighboring dates.
  Separate HTTP cases cover an already changed exception, a lost
  cancellation reply, EXRULE, an unmapped child and timed/all-day
  conversions. These provider details are outside the finite model.
- **Following** covers four local daily slots. Split on each surviving
  original key with one moved and extended event and a separate cancellation. Replay all 36
  combinations across the autumn Pacific offset change. Compare both
  expanded halves, including their UIDs, titles, times and exceptions.
  This operation belongs to local calendars.
- **Mirror** covers two UIDs, two content values plus absence and five
  accepted syncs, including reappearance after removal. Full snapshots can replace both UIDs, a delta changes
  one and a metadata refresh preserves both. Reject stale calendar and
  cursor revisions without partial state. Replays use ICS snapshots and
  the SQL path shared by remote providers.

These finite checks cover selected safety properties. They leave arbitrary
recurrence rules, external provider behavior, authentication internals,
all possible network interleavings and visual interaction to other tests.
The models reason about individual requests. Separate Google requests do
not constitute an atomic transaction.

## Review a failure

1. Inspect the failing action and shortest reported prefix. Compare the
   observed state with the server response, remote inventory and saved
   version. A replay specifies only the fields it observes. Keep zero
   hidden steps and add a failing history before fixing a gap.
2. Keep the negative controls in `calendar.model.test.ts`. Each injected
   fault must produce the named invariant or liveness failure and a trace.
   Each replay also corrupts one observation and checks the first mismatching
   line. If the model changes, review the bounds and the corresponding
   real implementation histories together.
3. Review every changed path in the `covered` list in
   `apps/server/test/calendar-verification/calendar-spec.ts`. Follow moved
   code and update the list when ownership changes. The fingerprint tracks
   file paths and LF-normalized contents. It only flags a needed review.
4. When only the fingerprint assertion fails, record the reviewed value
   from the test below, keeping one line. Repeat the suite and confirm
   the browser tests and the other affected verification skills still pass.

**Covered fingerprint:** `sha256:7b88886dd0251ab91fdbba9c9ab48e04a7176be8ef4a00ba8329ec26b4c62025`
