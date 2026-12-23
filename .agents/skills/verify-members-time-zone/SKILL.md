---
name: verify-members-time-zone
description: Model-check household member writes, account creation and removal, and household time zone concurrency and retries. Use when changing these endpoints or the corresponding web settings.
---

# Verify household members and time zone

The [time zone contract](../../../docs/household-time-zone.md) defines saved versions, exact retries and dependent writes. The member endpoints use opaque versions and create both accounts with the member.

| Model    | Invariant              | Check                                                               | Broken switch      |
| -------- | ---------------------- | ------------------------------------------------------------------- | ------------------ |
| Members  | `ReviewedVersion`      | Edits and removals spend the version the client reviewed.           | `stale-edit`       |
| Members  | `AtomicAccounts`       | The member and both accounts commit together with a new generation. | `partial-create`   |
| Members  | `RefusedRemoval`       | Removing a blocked member preserves the household data.             | `bypass-block`     |
| Members  | `CommittedPublication` | Committed member writes publish once and only after commit.         | `publish-rejected` |
| Members  | `MemberRecovery`       | Save failures retain drafts and lost replies preserve member count. | `new-id`           |
| TimeZone | `ZoneVersion`          | Competing changes from the same revision have one winner.           | `stale-zone`       |
| TimeZone | `ExactRetry`           | Only the current value or last exact retry can replay silently.     | `accept-older`     |
| TimeZone | `DependentZone`        | A dependent write uses its board zone or returns a mismatch.        | `unguarded-board`  |
| TimeZone | `KnownZone`            | Initial failure pauses consumers. Refresh failure retains the zone. | `use-device`       |
| TimeZone | `ReviewedChoice`       | The editor requires explicit review after a peer save.              | `skip-review`      |

## Run it

```sh
pnpm test --run apps/server/test/members apps/server/test/household-time-zone \
  apps/web/test/household/household-settings apps/web/test/household/household-time-zone
pnpm exec everystate -json -config .agents/skills/verify-members-time-zone/Members.cfg \
  .agents/skills/verify-members-time-zone/Members.tla
pnpm exec everystate -json -config .agents/skills/verify-members-time-zone/TimeZone.cfg \
  .agents/skills/verify-members-time-zone/TimeZone.tla
```

Set `TEST_DATABASE_URL` to run the real HTTP replays on PostgreSQL as well as SQLite. PostgreSQL tests create isolated schemas. One replay waits on a held zone update and checks that the dependent HTTP request is blocked in PostgreSQL before releasing the writer. SQLite serializes both operations on its connection. The remaining replays use the typed HTTP client, including simultaneous member edits and removals and simultaneous competing zone saves. A notification probe runs alongside the real publisher, reads committed member rows, and records even notifications that the change stream could coalesce.

| Model    | Generated | Distinct | Queue |
| -------- | --------: | -------: | ----: |
| Members  |     3,182 |      287 |     0 |
| TimeZone |    28,123 |    1,476 |     0 |

The mutation tests first check that a broken model violates its named invariant. They then remove that invariant and exhaust the remaining search. Server traces normalize opaque member and account identifiers by the write where they first appeared. The zone trace includes an A → B → A sequence, then an old replay and the immediately preceding request. Mounted traces exercise reviewed revisions and the effective zone before and after read failures. The mounted trace retries a committed create with a lost reply using the original ID. Corrupting the fourth observation to show a duplicate produces a mismatch on that line.

## Bounds and findings

- Members models one member, four committed mutations, and one mounted editor. Blockers are abstracted to a flag. HTTP tests check a calendar owner and a nonzero allowance balance, plus a database error after the first account insert. Allowance and reward accounting are covered by their own suites.
- The member editor keeps the create ID for the life of the draft. After a conflict it compares both name and colour with the saved member. A match confirms success. If the create draft has changed, it becomes an edit against the version just read and needs a new submission. A failed create read-back preserves the draft and its ID. An edit with different saved details still asks the user to reopen the refreshed member. An already removed member confirms removal.
- Save and removal allow five seconds for the write and any conflict read-back together. A timeout preserves the draft. Mounted tests use the virtual clock to cover stalled writes and read-backs. Recovery state lasts for the mounted draft.
- TimeZone models three changes and two named zones, plus the unset setting. The HTTP replay checks that `US/Eastern` and `America/New_York` match for a dependent write. The lock replay represents two transactions and does not model other lock orders or external SQL writers. Mounted tests cover confirming a lost save by reading the exact successor. The draft and any recovery state are local to the mounted editor.

## Fault injection

Each temporary change to shipped code failed the behavioral test shown below with the fingerprint test excluded. Server failures reproduced on both databases. All source was restored.

| Invariant              | Injected fault                               | Test that failed                            |
| ---------------------- | -------------------------------------------- | ------------------------------------------- |
| `ReviewedVersion`      | Drop the edit version condition in SQL.      | Accepts one writer from a reviewed version  |
| `AtomicAccounts`       | Skip the allowance account insert.           | Rolls back a failed account insert          |
| `RefusedRemoval`       | Ignore the allowance balance on removal.     | Preserves a member when removal is refused  |
| `CommittedPublication` | Notify before entering the transaction.      | Publishes each committed member write       |
| `MemberRecovery`       | Generate a fresh ID on each create retry.    | Reuses the create ID after a lost reply     |
| `MemberRecovery`       | Clear the draft on save failure.             | Keeps a draft on failure or timeout         |
| `ZoneVersion`          | Admit stale time zone saves.                 | Accepts one of two competing updates        |
| `ExactRetry`           | Replay any older version with the same zone. | Rejects older saves after A, B, A           |
| `DependentZone`        | Skip the mismatch guard for differing names. | Checks dependent writes after a zone commit |
| `KnownZone`            | Substitute the device zone on first failure. | Keeps date-dependent consumers paused       |
| `ReviewedChoice`       | Ignore the peer version in the review gate.  | Reviews a peer version before saving        |

Review the covered paths in `apps/server/test/members/household-spec.ts` and update the models and replays before refreshing the fingerprint.

**Covered fingerprint:** `sha256:1cb50531f1e0bd711bff721cced2e97dde8ec6cbd75b431a3bad3adb637d3302`
