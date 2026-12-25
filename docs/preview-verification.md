# Preview verification

A same-repository PR gets an app Preview, an MCP Preview and a Storybook
Preview from `preview.yml` when it is ready for review. Before merge, check
each change on those Previews and attach the evidence to the PR. Tests prove
the code. The Previews show the change working on a real deployment, and the
evidence lets a reviewer see it without checking out the branch.

## Work locally first

Previews and the public demo share Cloudflare's free daily limits, which
reset at midnight UTC. An open app tab keeps a live connection, and that
keeps its Durable Object running. Drafts get no Preview, so:

1. Open the PR as a draft.
2. Check every change on a local server, such as `pnpm dev`,
   `pnpm dev:cloudflare` or `pnpm storybook`. Compare with `main` there too.
3. When the work is finished, mark the PR ready for review. This deploys the
   Previews.
4. Check each change on the Previews once, capture the evidence and close
   every browser.

PRs that change only tests or docs get no Preview.
[Which PRs get a Preview](ci.md#which-prs-get-a-preview) has the exact rule.
Say in the PR that nothing changes at runtime.

## When the Previews are ready

The Preview comment on the PR links each Preview and names the commit it
deployed. Wait until it shows the PR's head commit. Every push to a PR that
is ready for review deploys again, so push finished work.

```sh
gh pr view --json headRefOid --jq '.headRefOid[0:7]'
gh pr view --json comments --jq '.comments[] | select(.author.login == "github-actions") | .body'
```

| Preview   | URL for PR 42                                                |
| --------- | ------------------------------------------------------------ |
| App       | `https://pr-42-fridgedoor.<subdomain>.workers.dev`           |
| MCP       | `https://pr-42-fridgedoor-mcp.<subdomain>.workers.dev/mcp`   |
| Storybook | `https://pr-42-fridgedoor-storybook.<subdomain>.workers.dev` |

If a later push changes behavior, verify again and replace the evidence.
For a larger rework, convert the PR back to a draft first. Its Previews stay
as they are until you mark it ready again or close it.
If a Preview failed to deploy, fix it or say why in the PR. A PR from a fork
gets no Previews. Verify it against `pnpm dev:cloudflare` and say so.

## What to capture

| Change                     | Evidence                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Screen or layout           | Screenshots of the changed screen at each affected size from `e2e/support/viewports.ts`: phone portrait, tablet portrait, tablet landscape and wall display. |
| Interaction or flow        | A short MP4 of the flow from the first action to the result, at the size the flow is designed for.                                                           |
| Component or story         | A Storybook Preview screenshot of the story, with the relevant Controls set.                                                                                 |
| API endpoint               | The `curl` requests and responses against the app Preview's `/api`, in a collapsed `<details>` block.                                                        |
| MCP tool or skill          | The `tools/call` or `skills/get` request and result from the MCP Preview, in a collapsed block.                                                              |
| Deployment or workflow     | Links to the workflow runs, and the requests that show the deployed result.                                                                                  |
| Docs, tests or refactoring | A note that nothing changes at runtime, plus a screenshot of any screen the refactor could affect.                                                           |

Show the real user path: touch, click or type as a person would, then show
the resulting state. Wait for the changed content before you capture,
not just the page frame. Capture the state before the change too when it
helps the comparison. Previews hold only demo data. Never capture tokens,
secrets, feed URLs or real household data.

## Capture with Playwright

Playwright and its browsers are installed for E2E. Keep capture scripts and
their output outside the repository, such as in a `mktemp -d` directory.
Run the script from the repository root over stdin so it resolves
`@playwright/test` from the workspace.

```js
import { chromium } from "@playwright/test";

const out = process.env.OUT;
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  recordVideo: { dir: out, size: { width: 390, height: 844 } },
});
const page = await context.newPage();
await page.goto(`${process.env.PREVIEW_URL}/tasks`);
await page.getByRole("heading", { name: "Tasks" }).waitFor();
await page.screenshot({ path: `${out}/tasks-phone.png` });
// Drive the changed flow with role locators here.
await context.close();
await browser.close();
```

Save the script as `capture.mjs` in that directory, then run it:

```sh
out=$(mktemp -d)
OUT=$out PREVIEW_URL=https://pr-42-fridgedoor.<subdomain>.workers.dev \
  node --input-type=module < "$out/capture.mjs"
ffmpeg -loglevel error -i "$out"/*.webm -c:v libx264 -pix_fmt yuv420p \
  -movflags +faststart "$out/tasks-flow.mp4"
```

Playwright records WebM. Convert it to H.264 MP4 so it plays inline on
GitHub. Keep each clip short and under 10 MB.

## Attach the evidence

GitHub CLI 2.99 or later uploads images and video with `--attach` and
rewrites relative references in the body to permanent
`github.com/user-attachments/assets/` URLs. Keep the evidence in a
`## Verification` section of the PR description. Write the whole body
to a file in the evidence directory and reference each file by name.

```md
## Verification

Checked on the Preview for `abc1234`.

| Phone portrait                         | Wall display                           |
| -------------------------------------- | -------------------------------------- |
| ![Tasks on a phone](./tasks-phone.png) | ![Tasks on the wall](./tasks-wall.png) |

Completing a chore from Today:

![Completing a chore](./tasks-flow.mp4)
```

```sh
gh pr edit 42 --body-file "$out/body.md" \
  --attach "$out/tasks-phone.png" \
  --attach "$out/tasks-wall.png" \
  --attach "$out/tasks-flow.mp4"
gh pr view 42 --json body --jq .body
```

Reference a video with image syntax too. gh replaces it with the bare asset
URL, which GitHub renders as a player. A plain path on its own line is not
recognized, and the video is appended to the end instead.

Paths in the body resolve relative to the body file. Without `--body-file`,
`--attach` appends to the existing description. Check that every reference
became a `user-attachments` URL. A partial upload still updates the PR and
exits non-zero. Use `gh pr comment 42 --attach ...` for evidence from a
later round when the description already holds earlier evidence.
