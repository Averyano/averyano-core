# Change log

## 0.1.0 (unreleased, branch v0.1)

Rewrite. Breaking: see README → "Migrating from 0.0.x".

- `App` replaces `Avery` + `Loader`: one frame loop (rAF or any `add/remove` ticker), one coalesced
  resize, persistent components, awaited hooks, app bus.
- `Component` queries on mount, cleans up `listen()`, `$on()`, `onCleanup()` and children on
  destroy, and can mount again. `GlobalHandler`'s global callback lists are gone.
- Router core with adapters: `historyRouter` (one document, many URLs) and `fetchRouter` (fetch and
  swap documents); custom adapters (example: Barba).
- Fixed from 0.0.9: link listeners never removed; destroy ran on every component ever created;
  `$on` had no off; `Page.hide()` never resolved; dynamic routes never matched with locales;
  `LOCALES` global crash; `?id=` / `#` read the old URL; back button during a transition started a
  second navigation; `pushState` after the new page was created; fetch errors left links dead and
  non-200 hard-redirected to `/404`; cmd-click hijacked; `<head>` never updated; detection not
  awaited; whole lodash bundled.
- `extras/preloader`: Preloader rebuilt without gsap (progress events, `--progress`, promise from `load()`).
- Removed: image hover effect (site code), Firebase analytics, cookie / webp / idle-callback utils,
  `lodash`, `events`, `gsap` dependencies.

## 0.0.9 (2025-11-11)

- [data-lang-code] for multilingual SPA

## 0.0.8 (2025-04-17)

- same page routing fixed

## 0.0.7 (2025-04-06)

- minor store routing fix

## 0.0.4 (2024-03-02)

- routing fix (// to /)

## 0.0.3 (2024-03-02)

- general bug fixes

## 0.0.2 (2024-02-26)

- working on examples and numerous bug fixes

## 0.0.1 (2024-02-23)

- published the package
