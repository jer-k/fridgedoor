# Carousel Previous and Next controls

The Photo carousel lets a user move one slide at a time with its Previous
and Next buttons. Its status region announces the current photo and its
indicator marks the same photo selected.

## Sub-features

- `start-bound` shows Dunes selected, with Previous disabled and Next enabled.
- `next` moves to Glacier and enables Previous.
- `previous` returns to Dunes and disables Previous again.
- `selection-request` traces the action to acceptance and checks that the
  Carousel Model records the accepted move in `intent` (from, index, step).

## How to get to it (user POV)

Open `CarouselExample/photo` from the Workbench. Find the `Photo carousel`
region. The `Previous photo` and `Next photo` buttons sit above the
`Choose photo` tablist.

## Driving it with verify-component

Use the [baseline preconditions](../README.md#baseline-preconditions) and
run these blocks in Bash in the same shell.

- **Open the case.** The Workbench mounts and connects a DevTools session.

  ```sh
  node "$verify/browser.ts" open CarouselExample/photo --bare --viewport "tablet portrait"
  node "$verify/instance.ts" doctor
  run=$(node "$verify/browser.ts" run-dir)
  ```

- **Check the start bound.** Dunes is announced and selected, Previous is
  disabled, and Next is enabled.

  ```sh
  node "$verify/browser.ts" expect --role region --name "Photo carousel"
  node "$verify/browser.ts" expect --role button --name "Previous photo" --disabled
  node "$verify/browser.ts" expect --role button --name "Next photo" --enabled
  node "$verify/browser.ts" expect --role status --name '' --text Dunes --attr aria-live=polite
  node "$verify/browser.ts" expect --role tab --name Dunes --attr aria-selected=true
  node "$verify/browser.ts" snapshot --aria --path start.aria.txt
  ```

- **Advance.** Choose Next. Glacier becomes the visible photo, status and
  selected tab. Dunes is deselected and Previous becomes enabled. Trace the
  button event to `RequestedSlide`, then check the parent's accepted index and
  the Carousel's received index and intent.

  ```sh
  node "$verify/browser.ts" click --role button --name "Next photo"
  node "$verify/browser.ts" expect --role status --name '' --text Glacier
  node "$verify/browser.ts" expect --role tab --name Glacier --attr aria-selected=true
  node "$verify/browser.ts" expect --role tab --name Dunes --attr aria-selected=false
  node "$verify/browser.ts" expect --role button --name "Previous photo" --enabled
  node "$verify/browser.ts" expect --role group --name Glacier --attr data-in-view
  node "$verify/browser.ts" snapshot --aria --path next.aria.txt
  node "$verify/browser.ts" screenshot --path next.png
  node "$verify/log.ts" capture --out next
  next_press=$(node "$verify/log.ts" entries --tag PressedControl --field step=1 --first --seq)
  next_slide=$(node "$verify/log.ts" caused "$next_press" --tag RequestedSlide --seq)
  node "$verify/log.ts" chain "$next_slide" --out next/chain.json
  node "$verify/log.ts" expect-entry "$next_press" --message _tag=PressedControl --message step=1 --event RequestedIndex.reason=button --event RequestedIndex.index=1 --out next/control.json
  node "$verify/log.ts" expect-state --path /CarouselExample --model index=1
  node "$verify/log.ts" expect-state --path '/CarouselExample/Carousel[photos]' --props index=1 --model 'intent={"from":0,"index":1,"step":1}'
  ```

- **Return.** Choose Previous. Dunes becomes the visible photo, status and
  selected tab. Glacier is deselected and Previous becomes disabled. Check
  acceptance and the recorded intent for the reverse move.

  ```sh
  node "$verify/browser.ts" click --role button --name "Previous photo"
  node "$verify/browser.ts" expect --role status --name '' --text Dunes
  node "$verify/browser.ts" expect --role tab --name Dunes --attr aria-selected=true
  node "$verify/browser.ts" expect --role tab --name Glacier --attr aria-selected=false
  node "$verify/browser.ts" expect --role button --name "Previous photo" --disabled
  node "$verify/browser.ts" expect --role group --name Dunes --attr data-in-view
  node "$verify/browser.ts" snapshot --aria --path previous.aria.txt
  node "$verify/browser.ts" screenshot --path previous.png
  node "$verify/log.ts" capture --out previous
  previous_press=$(node "$verify/log.ts" entries --tag PressedControl --field step=-1 --first --seq)
  previous_slide=$(node "$verify/log.ts" caused "$previous_press" --tag RequestedSlide --seq)
  node "$verify/log.ts" chain "$previous_slide" --out previous/chain.json
  node "$verify/log.ts" expect-entry "$previous_press" --message _tag=PressedControl --message step=-1 --event RequestedIndex.reason=button --event RequestedIndex.index=0 --out previous/control.json
  node "$verify/log.ts" expect-state --path /CarouselExample --model index=0
  node "$verify/log.ts" expect-state --path '/CarouselExample/Carousel[photos]' --props index=0 --model 'intent={"from":1,"index":0,"step":-1}'
  ```

## Gotchas

- The status region has visible text and an empty accessible name. Use
  `--name ''` with `--text`.
- `RequestedIndex` is an event on the `PressedControl` frame. Inspect that
  frame as well as the causal chain for the consumer's `RequestedSlide`.
- Time travel omits the track mount's imperative `--carousel-movement`
  update. Use the live screenshot and the captured Model for position.
- The Model retains `intent` after acceptance by design. When syncing a move,
  the track uses its step only if the revision changed, `intent.from` matches
  the prior selection, and `intent.index` matches the current index.
