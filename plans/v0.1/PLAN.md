# @averyano/core v0.1 + portfolio port: plan

Goal: rewrite the framework as a small, dependency-free component system with a pluggable
router, fix every known 0.0.9 bug, then move the portfolio (`three-motion-portfolio`) onto it and
give each project its own URL.

## Design

### Package
- `type: module`, `main`/`exports` point at `src/` (no build). Exports:
  `.` (everything), `./router/history`, `./router/fetch`.
- Zero runtime deps (drop `events`, `lodash`, `gsap`). Old Preloader / image hover / analytics /
  GlobalHandler / Loader / CustomRouter are removed; they live in git history and npm 0.0.x
  (old sites pin `^0.0.4` / `^0.0.8`, which never resolves to 0.1).

### Emitter
`on(name, fn) → off()`, `once`, `off`, `emit(name, ...args)` (iterates a copy), `clear()`.
`App` is an Emitter and acts as the app bus.

### Component
- `new Component({ element, elements, components })`, same selector rules as 0.0.x
  (string → element / NodeList / null; arrays; nested objects keyed by their own key, not by
  the `findParent` search), resolved on mount, not in the constructor. `refresh()` re-queries.
- Lifecycle (driven by the parent / app):
  `mount(parent)` → query → children declared in the constructor (or added before mount) mount →
  `create()` (children added here mount at once) → `addEventListeners()` → `onResize(viewport)`.
  A child whose markup the parent renders in `create()` is added in `create()`.
  `update(frame)` every frame while mounted (only components that define it).
  `onResize({ width, height, dpr })` top-down.
  `destroy()` → children destroy (reverse) → `removeEventListeners()` → automatic cleanup
  (listen(), $on(), onCleanup()) → detached. Idempotent. A destroyed component can mount again.
- No root element found (selector given, nothing matched) → `elements` resolve to null, never to
  document-wide matches. No selector at all → children are queried in the document.
- `listen()` on an unmounted component is a no-op; `onCleanup()` on an unmounted component runs at once.
- Self-cleaning helpers: `listen(target, type, fn, opts)`, `$on(name, fn)` (app bus),
  `$emit(name, ...args)`, `onCleanup(fn)`, `add(child)`, `remove(child)`.
  `this.app`, `this.parent` set on mount. `$on` before mount is deferred to mount.
- `this.components` (object or array) declared in the constructor is mounted with the parent.

### Page (extends Component)
- `show(ctx)`, `hide(ctx)` (async, resolve when the animation ends; default resolve at once).
- `onRoute(to, from, ctx)` for a route change that stays on the same page (no DOM swap); the
  router waits for its promise before the next navigation runs.
- `route` = current match.

### App
```js
new App({
  routes: [{ path: '/projects/:id?', page: ProjectsPage, title: (to) => '...' }, { path: '*', page: NotFound }],
  router: historyRouter() | fetchRouter({ container: '.content' }) | custom adapter | null,
  components: [Canvas, Cursor],      // persistent, mounted once (instances or classes)
  ticker: 'raf' | gsap.ticker,       // anything with add(fn) / remove(fn)
  locales: { codes: ['en', 'fr'], fallback: 'en' },
  hooks: { beforeLeave, afterLeave, beforeEnter, afterEnter, error },   // awaited
})
await app.start(); app.go(url, { replace }); app.page; app.route; app.destroy()   // destroy is final
```
- Frame loop: one rAF (or given ticker); `frame = { time, delta }`, delta in seconds, clamped
  to `[0, maxDelta]` (rAF's first timestamp can predate performance.now()).
- Resize: window `resize`, coalesced to one call per frame (optional debounce ms); viewport
  passed down the tree, `resize` emitted on the bus.
- Route pages: a class is instantiated per visit and destroyed on leave; an instance is
  remounted.

### Router core (inside App)
- `match(url)` → `{ url, path, params, query, hash, locale, route }`; patterns `:name`,
  `:name?`, `*`, trailing slash ignored, locale prefix stripped first.
- Navigation pipeline, serialized (one runs; while it runs only the latest request is kept):
  - hash-only change on the same path → `hash` event, no lifecycle.
  - same page → `adapter.commit(to)` (history) → `page.onRoute(to, from, ctx)`.
  - other page → `adapter.load(to)` starts in parallel with `beforeLeave → page.hide → afterLeave → destroy`,
    then `adapter.commit(to, loaded)` (DOM/head swap + history) → mount new page →
    `beforeEnter → show → afterEnter`.
  - failure in load → `adapter.fail(to, err)` (default: `location.assign(url)`); the lock is
    always released; errors go to `hooks.error` + `error` event.
- `ctx` given to adapters: `navigate(url, { history: 'push'|'replace'|false, trigger, state })`,
  `leave(to)`, `enter(to)`, `update(to)` (primitives for externally driven routers like barba),
  `match(url)`, `isSamePage(url)`, `app`.
- Adapter: `{ start(ctx), load?(to, { signal }), commit?(to, loaded), fail?(to, err), go?(url, opts), destroy() }`.

### Built-in adapters
- `historyRouter({ links, scroll })`: delegated click handler (one listener, no per-link
  bookkeeping), popstate with direction (`back` / `forward`) from an index in `history.state`,
  `pushState` before the new page mounts, route `title` applied.
- `fetchRouter({ container, head, prefetch, cache, links })`: everything above plus fetch with
  AbortController, cache (LRU), hover prefetch, container swap (`data-template` → wrapper
  `data-page`), `<head>` swap for title / description / og / twitter / canonical / theme-color /
  html lang, scroll restore (manual restoration, saved in history.state), hash targets,
  non-HTML / non-ok / network error → full page load.
- Link rules (shared): left click, no modifier keys, not defaultPrevented, `<a href>` same
  origin, no `target` (except `_self`), no `download`, no `rel~=external`, not inside
  `[data-router-ignore]`; selector option (`'a[href]'` default, `'[data-page-link]'` for
  opt-in sites).
- Barba adapter: example in `examples/barba-adapter.js` + README, not part of the core.

### 0.0.9 bugs → where fixed
| # | Bug | Fix |
|---|---|---|
| 1 | removeLinkListeners removes nothing, linksAdded leaks | delegated click, no per-link listeners |
| 2 | GlobalHandler never unregisters; destroys persistent components | component tree, scoped destroy |
| 3 | $on double-registers, no $off | Emitter returns off; auto-off on destroy |
| 4 | Page.hide never resolves | default async hide resolves |
| 5 | dynamic routes never match after locale expansion | compiled patterns, locales stripped first |
| 6 | LOCALES global ReferenceError | `locales` option |
| 7 | ?id= / # read old URL | match() of the target URL, hash event |
| 8 | popstate ignores isChanging | serialized queue for every trigger |
| 9 | pushState after afterEnter | commit before mount |
| 10 | fetch error leaves links dead / non-200 hard reload to /404 | finally-unlock, fail → location.assign(url) |
| 11 | modifier clicks hijacked; crash on missing link | link rules |
| 12 | head never swapped | head swap in fetchRouter, route title |
| 13 | async detection not awaited | removed from core (start() is async and awaited) |
| 14 | full lodash import | no deps |

## Phases and slices (gate = command that must pass)

### A. Core (@avery)
- A1 Tooling: package.json (0.1.0-dev, exports, scripts), vitest + happy-dom dev deps, remove old
  src, `.gitignore`. Gate: `bun run test` runs (0 tests ok).
- A2 Emitter + tests. Gate: `bun run test`.
- A3 Component (query, lifecycle, cleanup, remount) + tests.
- A4 App: ticker, resize, persistent components, Page base + tests.
- A5 Router core: matching (params, optional, wildcard, locales), queue, pipelines + tests with a
  fake adapter.
- A6 historyRouter + tests (links, popstate direction, title).
- Review A.

### B. fetchRouter + example (@avery)
- B1 fetchRouter + tests (load, cache, abort, head swap, scroll, fail paths).
- B2 `examples/vite` (3 pages: home, list, item/:id) using fetchRouter + a canvas-like
  persistent component; `examples/history` single-page states demo.
- B3 Browser checks (`scripts/check/*.mjs`, playwright-core + system Chrome): back/forward during
  a transition, cmd-click opens a new tab, head swap, 50 navigations without growing listener
  count, deep link.
- B4 Barba adapter example + docs (README, CLAUDE.md, CHANGELOG).
- Review B.

### C. Port the portfolio (three-motion-portfolio)
- C1 Link the framework (`"@averyano/core": "file:../@avery"`), App with historyRouter but no
  route changes yet (single `/projects` route), ticker + resize through the App. Gate: build +
  existing checks.
- C2 Split main.js into modules/components (config, util, shaders, textures, Slot, Reel,
  transitions, peek, input, chrome, cursor, theme) with identical behaviour. Gate: peek 42,
  swipe 22, switch 70, gui 33 (dev server), perf (dist), orient, build size, 0 console errors.
- Review C.

### D. Routes (portfolio)
- D1 `/projects/:id`: cover click / next project / all projects go through `app.go`; back /
  forward run the open / close / switch transitions; deep link opens the gallery directly;
  title per project. Dev server rewrite for `/projects/*`.
- D2 Build: one HTML per project (`dist/projects/<id>.html`) with own title / og:url /
  description; `_redirects` / worker preview checks (`/projects/warsaw` 200, unknown id 404).
- D3 Check script `scripts/check/routes.mjs` + existing checks; docs (CLAUDE.md, README).
- Review D.

### E. Stretch
- Port Preloader / image hover to `src/extras` on the new Component (gsap optional peer).
- npm publish prep (README, CHANGELOG, `files` field) — publishing itself is the user's call.
