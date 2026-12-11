# @averyano/core

Vanilla JS component system + pluggable router. Author: Chris (Averyano). Remote
`Averyano/averyano-core`. Older sites use 0.0.x (averyano-website `^0.0.8`, daria-utkina-2023
`^0.0.4`; a caret on 0.0.x pins the patch, so 0.1 never reaches them).

v0.1 rewrite (Dec 2026): plan, rules and progress ledger in `plans/v0.1/` (PLAN.md = design,
PROGRESS.md = decisions + log). Public API and usage: README.md. First consumer:
`../three-motion-portfolio` (branch `framework`).

## Rules

- No comments in code (user rule). Explanations go into README / this file / plans.
- Plain ES2022 modules, no TypeScript, no build step; `src/` is what ships (`exports` map).
- Zero runtime dependencies. Dev only: vitest, happy-dom, vite, playwright-core.
- Tabs, no semicolons, single quotes.
- The user pushes and publishes. Don't `git push` or `npm publish`.

## Layout

```
src/
  index.js          public exports
  Emitter.js        on → off, once, off, emit (over a copy, skips listeners removed mid-emit), listenerCount
  Component.js      query on mount, lifecycle, static vs dynamic children, listen / $on / onCleanup cleanup
  dom.js            resolveElement / resolveElements (0.0.x selector rules)
  Page.js           async show / hide / onRoute
  App.js            ticker (raf or add/remove object), coalesced resize, persistent components, owns Router
  router/
    match.js        compilePath / compileRoutes / matchUrl / splitLocale / localize
    Router.js       queue + pipelines (initial, other page, same page, hash, same), staticRouter default
    links.js        link rules, history.state index helpers
    history.js      historyRouter adapter
    fetch.js        fetchRouter adapter (fetch, cache, prefetch, container + head swap, scroll restore)
  extras/
    Preloader.js    [data-pre] loader with progress (no gsap); exported as `./extras/preloader` and from index
test/               vitest (happy-dom): emitter, component, app, router, history, fetch
examples/site/      Vite MPA: fetchRouter pages + /states historyRouter demo (also the check target)
examples/adapters/  barba.js (example adapter, not covered by checks)
scripts/check/site.mjs  browser checks (playwright-core, system Chrome, vite preview on :4179)
plans/v0.1/         PLAN.md, PROGRESS.md, RULES.md
```

## Commands

- `bun run test`: unit tests (all must pass before a commit).
- `bun run check`: builds the example, runs it in headless Chrome, 26 checks.
- `bun run example`: dev server for the example (`/`, `/about`, `/cases/one`, `/states/b`).

## Design notes worth knowing

- Lifecycle order: query → declared children mount → `create()` → `addEventListeners()` → `onResize()`.
  Children added in `create()` mount immediately and are dropped on destroy (recreated by the next
  `create()`); declared / pre-mount children stay and remount.
- Missing root element (selector given, no match) → all `elements` null, never document-wide matches.
- `listen()` on an unmounted component is a no-op; `onCleanup()` on an unmounted one runs at once.
- Queue: marked running before the task starts (a `beforeLeave` hook that calls `app.go` waits);
  `finally` always unlocks and runs the latest waiting request.
- Reuse rule: same page ref keeps the instance (`onRoute`) when `route.reuse ?? adapter.reuse ?? !adapter.load`.
- Page template: route `name`, else adapter `ctx.template` (fetch: swapped container's
  `data-template`), else the page element's `data-template`; set before mount.
- History index lives in `history.state.__avery`; popstate onto an entry without it (a native hash
  jump the browser just pushed) counts as a new entry (index + 1) and stamps it. A popstate while a
  navigation is still loading aborts that navigation before it commits.
- `App.destroy()` is final (bus cleared); `start()` afterwards throws.
- Frame loop: the rAF ticker requests the next frame before running components, so one throwing frame
  doesn't stop the loop (an error repeats every frame instead of freezing the page). Components update in
  the order they were added; a canvas app puts its renderer last. The first frame's delta counts from
  `start()` (clamped), not 0.
- happy-dom quirk: a click dispatched on a child of an `<a>` navigates before document listeners
  run; tests click the anchor itself (real browsers are fine, see `bun run check`).
- Playwright quirk (checks): `framenavigated` also fires for pushState / replaceState; detect real
  document loads with a `window` marker instead.
