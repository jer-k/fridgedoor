---
name: verify-admin-access
description: Model-check household administration access, household-name saves, and explicit sign-in. Use when changing the administrator gate, configuration, household-name store, or name form.
---

# Verify household administration access

Use the [HTTP contract](../../../docs/admin.md) when reviewing the models.

| Config | Property               | Check                                                                                                                         | Broken switch      |
| ------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Gate   | `ProtectedCredentials` | Protected admission requires the correct credentials.                                                                         | `skip-credentials` |
| Gate   | `MisconfiguredDenies`  | Bad settings deny gated requests with either demo flag.                                                                       | `bad-config`       |
| Gate   | `OpenModes`            | Disabled closes administration and leaves household writes open. Demo opens ordinary administration with the required intent. | `close-disabled`   |
| Gate   | `GoogleProtectedOnly`  | Only protected mode may change a Google link grant.                                                                           | `open-google`      |
| Gate   | `DeliberateWrites`     | A write requiring intent rejects a bad or missing header, another site, or a foreign host.                                    | `skip-intent`      |
| Gate   | `AdminReadChallenge`   | The protected admin GET endpoint challenges on missing or incorrect credentials. Other declared endpoints never challenge.    | `challenge-all`    |
| Gate   | `PrivateDenials`       | Gated responses are uncached and omit credentials. Gate denials neither write nor publish.                                    | `cache-denial`     |
| Name   | `ConcurrentSaves`      | Different edits based on one revision cannot both commit.                                                                     | `ignore-version`   |
| Name   | `ExactRetry`           | A lost reply can be recovered without a second write or publication. Older requests conflict even when the name returns.      | `old-receipt`      |
| Name   | `ReviewedVersion`      | A draft cannot be submitted against a newer revision until the user keeps it.                                                 | `auto-review`      |
| Name   | `DraftRetention`       | Failed saves keep the draft and retries use the reviewed version. A successful save, equal read or Discard clears the draft.  | `drop-draft`       |
| Name   | `ExplicitReads`        | The admin page requests its protected read on entry or on an explicit press.                                                  | `auto-read`        |

## Run it

```sh
pnpm test --run apps/server/test/admin apps/web/test/pages/admin.play.test.ts
pnpm exec everystate -json -config .agents/skills/verify-admin-access/Gate.cfg \
  .agents/skills/verify-admin-access/AdminGate.tla
pnpm exec everystate -json -config .agents/skills/verify-admin-access/Name.cfg \
  .agents/skills/verify-admin-access/AdminName.tla
```

Set `TEST_DATABASE_URL` to run the HTTP suite on PostgreSQL as well as
SQLite. PostgreSQL tests use isolated schemas. Each broken model reaches
its named invariant and exhausts the search when that invariant is removed.

| Config | Generated | Distinct | Queue |
| ------ | --------: | -------: | ----: |
| Gate   |   291,601 |      540 |     0 |
| Name   |    24,595 |      652 |     0 |

The gate replay classifies real HTTP responses and checks denied requests
against SQL snapshots and the commit-time publication count. It captures
HTTP logs and looks for synthetic credential values. The name replay
launches two HTTP saves concurrently, traces the winning change and the
conflict, then moves the name away and back. It discards the final update
response and replays that request and an older matching-name request.
The mounted page trace uses the real commands and typed HTTP requests with
scripted responses and a virtual clock. It covers a canceled prompt, idle
time, timeout, exact retry, refresh, conflict, explicit review and Discard.
Each conformance trace checks that a changed observation reports the first
mismatching line.

## Bounds and audit findings

- Gate uses absent, valid and invalid credential settings. It partitions
  intent by the first invalid dimension. It models authorization, with
  admitted writes free to reach domain validation. The API inventory is
  compared with an explicit list of all fifteen endpoints using `AdminGate`.
  The separate private Node photo gate and wall key are exercised directly
  in `apps/server/test/photos/api.test.ts`, outside these models.
  The Google grant replay checks the protected-only handler after the gate.
  An authorized request for an absent link reaches the 404 domain result.
  Actual grants and their use are covered by [verify-calendar](../verify-calendar/SKILL.md).
  Named displays are exercised only at that gate. Pairing proofs, challenge
  expiry and link transitions belong to [verify-display-pairing](../verify-display-pairing/SKILL.md).
- The Effect router also routes an implicit `HEAD /api/admin` through GET.
  A credentialless protected HEAD returned 401 with the same challenge
  in a direct HTTP probe. The model checks declared API methods.
- The server compares Origin with Host and accepts either HTTP or HTTPS.
  A direct HTTP probe accepted an HTTPS Origin with the same Host when
  `Sec-Fetch-Site` was absent. The contract relies on the trusted TLS
  proxy and browser fetch metadata for scheme-sensitive checks.
- Name uses three possible names, an unnamed initial state and three
  revisions after it. The store interleaves the commits of competing
  requests. Identical concurrent requests can both return the committed
  result, with one version bump. The mounted page models completed command
  outcomes. Browser-native prompt behavior and draft persistence after
  leaving the page are outside the model.

## Fault injection

Each row temporarily changed shipped code. The named behavioral test
failed with fingerprint checking excluded. The source was restored after
each run.

| Property               | Injected fault                                        | Behavioral test and observed failure                                               |
| ---------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `ProtectedCredentials` | Skip credential verification.                         | Protected gate replay observed admission with missing credentials.                 |
| `MisconfiguredDenies`  | Treat a missing half of the credential pair as demo.  | Bad credential settings test observed demo in place of misconfigured.              |
| `OpenModes`            | Remove the disabled exception for household writes.   | Disabled gate replay observed a rejected time zone write.                          |
| `DeliberateWrites`     | Skip deliberate write checks.                         | Protected gate replay observed admission with no intent header.                    |
| `AdminReadChallenge`   | Challenge for writes in the admin group.              | Protected gate replay observed a challenge on a PUT.                               |
| `PrivateDenials`       | Use a cacheable directive on a failure response.      | Protected gate replay observed a response without `no-store`.                      |
| `PrivateDenials`       | Publish on an unauthorized request.                   | Protected gate replay counted a publication on a denial.                           |
| `PrivateDenials`       | Log the synthetic username.                           | Protected gate replay found a credential in captured logs.                         |
| `ConcurrentSaves`      | Remove the SQL version predicate.                     | Competing saves both returned 200.                                                 |
| `ExactRetry`           | Accept arbitrarily old requests for the current name. | Store conformance observed success on a displaced request after the name returned. |
| `ExactRetry`           | Publish on a successful retry.                        | Name replay counted an extra publication.                                          |
| `ReviewedVersion`      | Automatically rebase the draft on refresh.            | Mounted name trace lost the review prompt.                                         |
| `DraftRetention`       | Clear the draft when a save fails.                    | Mounted name trace could no longer retry successfully after the timeout.           |
| `ExplicitReads`        | Reload access after the browser cancels.              | Explicit retry test observed the editor open before any press.                     |
| Endpoint inventory     | Remove the gate from the name write.                  | The reflected contract was missing a gated endpoint.                               |

HTTP faults were caught on both SQLite and PostgreSQL. The endpoint
inventory uses the contract directly. The mounted page faults were
caught by the indicated page tests.

Covered paths and normalized contents are hashed in
`apps/server/test/admin/admin-spec.ts`. Review changes to these paths
and rerun the models and replays before refreshing the hash.

**Covered fingerprint:** `sha256:1efb689758fd2ada2250cbb1b9abc8736139ddb13569fae1d066bf0600006484`
