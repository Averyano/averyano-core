# @averyano/core

A small vanilla JavaScript component system with a pluggable router. No runtime dependencies, no
build step (plain ES modules).

What you get:

- **Components** with a declarative element query, a predictable lifecycle and automatic cleanup
  (DOM listeners, bus listeners, anything registered with `onCleanup`): destroying a component
  undoes everything it set up.
- **An app** that owns one frame loop and one resize listener and passes both down the component tree.
- **A router core** that serializes navigations and runs page transitions, with adapters that decide
  where pages come from: `historyRouter` (one document, many URLs), `fetchRouter` (fetch and swap
  documents), or your own (Barba, vue-router, anything).

```sh
bun add @averyano/core
```

## Quick start

```js
import { App, Component, Page } from '@averyano/core'
import { fetchRouter } from '@averyano/core/router/fetch'

class Cursor extends Component {
	constructor() {
		super({ element: '.cursor' })
		this.x = 0
	}
	addEventListeners() {
		this.listen(window, 'pointermove', (e) => (this.x = e.clientX))
	}
	update() {
		this.element.style.transform = `translateX(${this.x}px)`
	}
}

class Home extends Page {
	constructor() {
		super({ element: '.content', elements: { title: 'h1', items: '.item' } })
	}
	async show() {
		await this.element.animate([{ opacity: 0 }, { opacity: 1 }], 300).finished
	}
	async hide() {
		await this.element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).finished
	}
}

const app = new App({
	router: fetchRouter({ container: '.content' }),
	components: [Cursor],
	routes: [
		{ path: '/', page: Home },
		{ path: '/work/:slug', page: () => import('./pages/Work.js') },
		{ path: '*', page: NotFound },
	],
})

await app.start()
```

## Component

```js
new Component({ element, elements, components })
```

- `element`: selector or element, resolved on mount (`this.element`).
- `elements`: selectors resolved inside `element` (`this.elements`). A string gives the element when
  one matches, a NodeList when several match, `null` when none do. Arrays and nested objects keep their
  shape. Without `element` the document is searched; with an `element` that isn't found, every entry is `null`.
- `components`: child components (instances or classes) mounted with this one. They survive a remount.

Lifecycle, driven by the parent or the app:

| Method | When |
|---|---|
| `create()` | after the query and after declared children mounted |
| `addEventListeners()` | after `create()` |
| `onResize({ width, height, dpr })` | on mount and on every (coalesced) window resize |
| `update({ time, delta, now })` | every frame while mounted, only if the component defines it |
| `removeEventListeners()` | on destroy |
| `destroy()` | idempotent; children first (reverse order), then cleanup; the instance can mount again |

Helpers that clean up after themselves on destroy:

| Helper | Does |
|---|---|
| `listen(target, type, fn, options)` | `addEventListener` on an element, window, document or a NodeList; returns `off` |
| `$on(name, fn)` / `$once(name, fn)` | listen on the app bus; returns `off` |
| `$emit(name, ...args)` | emit on the app bus |
| `onCleanup(fn)` | run `fn` on destroy (runs at once if the component is not mounted) |
| `add(child)` / `remove(child)` | children added in `create()` are destroyed with the parent and recreated by the next `create()` |
| `$(selector)` / `$$(selector)` | query inside the root element |
| `refresh()` | re-run the element query after the DOM changed |

Every component is also an `Emitter` (`on`, `once`, `off`, `emit`) for local events.

## Page

`Page` extends `Component` with transition hooks the router awaits:

- `show(ctx)`, `hide(ctx)`: enter and leave animations. Resolve when done.
- `onRoute(to, from, ctx)`: the URL changed but the page stays (same page on another route, see
  "Reuse"). The router waits for this promise before it runs the next navigation.
- `route`: the current match; `template`: route `name`, else the container's `data-template`.

`ctx` carries `from`, `to`, `trigger` (`initial`, `link`, `popstate`, `api`), `direction`
(`back` / `forward` on popstate), `initial` and `history`.

## App

```js
const app = new App({
	routes,                  // see Routes
	router,                  // adapter; null = no client navigation (app.go does a full page load)
	components,              // persistent components (instances or classes), mounted once
	ticker: 'raf',           // or anything with add(fn) / remove(fn), e.g. gsap.ticker; false = none
	maxDelta: 0.1,           // seconds; frame delta is clamped to [0, maxDelta]; the first frame counts from start()
	resize: { debounce: 0 }, // 0 = once per frame; > 0 = wait for quiet (ms); { sync: true } = inside the event
	locales,                 // { codes: ['en', 'fr'], fallback: 'en', prefixFallback: false }
	hooks,                   // awaited: beforeLeave, afterLeave, beforeEnter, afterEnter, error
})
await app.start()
app.go('/work/a', { replace: true })
app.page; app.route; app.viewport; app.router
app.destroy()              // final: create a new App to start again
```

The app is the bus. Events: `start`, `beforeLeave`, `afterLeave`, `beforeEnter`, `afterEnter`,
`route` (same-page change), `hash`, `same`, `notfound` (first URL matched nothing), `resize`,
`error`, `destroy`. Hooks are awaited, events are not.

## Routes

```js
{ path: '/work/:slug', page: Work, name: 'work', title: (to) => `${to.params.slug} — Studio`, reuse: false }
```

- `path`: `/static`, `/:param`, `/:optional?`, `/files/*` (`params.wildcard`), `*`, or an array of
  paths. Trailing slashes are ignored; with `locales`, the locale prefix is stripped first
  (`to.locale`). The first route that matches wins.
- `page`: a `Page` class (new instance per visit), an instance (remounted), or a function returning
  either (or a module with `default`) for lazy loading.
- `title`: string or function, applied after every navigation to the route.
- `reuse`: see below.

A match (`to`, `from`, `app.route`) has `url`, `pathname`, `path`, `params`, `query`, `search`, `hash`,
`locale`, `route`, `name`.

### Navigation pipeline

Every navigation goes through one queue. While one runs, only the latest new request waits;
older waiting requests resolve with `{ superseded: true }`.

- Same path and query, other hash: adapter `commit` + `hash`, `hash` event. No lifecycle.
- Same page (reuse): adapter `commit` → `page.onRoute(to, from, ctx)`.
- Other page: adapter `load` and lazy page start → `beforeLeave` → `page.hide` → `afterLeave` →
  destroy → adapter `commit` (history, DOM) → mount → `beforeEnter` → `page.show` → `afterEnter`.
- A failed load goes to adapter `fail` (default: full page load). Errors go to `hooks.error` and
  the `error` event; the queue is always released.

### Reuse

When `from` and `to` use the same page (same route, or same `page` value), the instance is kept and
`onRoute` runs instead of leave/enter if `route.reuse ?? adapter.reuse ?? !adapter.load`. In short:
with `historyRouter` the page stays (there is no new document), with `fetchRouter` the page is
remounted on the new document unless the route says `reuse: true`.

## Adapters

### historyRouter

```js
import { historyRouter } from '@averyano/core/router/history'
historyRouter({ links: 'a[href]', ignore: '[data-router-ignore]', scroll: false })
```

One document, many URLs (canvas sites, galleries). Takes over link clicks that match a route,
handles back/forward with a direction, keeps the URL in step with the page shown. `scroll: 'top'`
scrolls to the top on new entries.

### fetchRouter

```js
import { fetchRouter } from '@averyano/core/router/fetch'
fetchRouter({ container: '.content', wrapper, head, prefetch: 'hover', cache: 20, maxAge: 300000, scroll: 'restore', fetch })
```

Classic multi-page site, smooth transitions. Fetches the next document (while the current page
leaves), swaps `container` and the head entries in `head` (title, description, robots,
theme-color, og:*, twitter:*, canonical, hreflang alternates, html `lang` / `dir`), sets
`data-page` on the wrapper from the container's `data-template`, restores scroll positions on
back/forward (saved while scrolling and before each leave), scrolls to `#hash` targets. Documents are
cached (LRU, `cache` entries, `maxAge` ms) and prefetched on hover. A redirect is matched again: same page
keeps going on the final URL, another page or another origin falls back to a full load. Back pressed
while a document loads cancels that navigation. Non-OK responses, non-HTML, a missing container or a network error fall back
to a normal page load. Scripts inside the swapped container are not executed.

### Link rules (both adapters)

A click is taken over only when: left button, no modifier keys, not already prevented, an `<a href>`
matching `links`, same origin, http(s), no `target` other than `_self`, no `download`, no
`rel="external"`, not inside `[data-router-ignore]`, not a same-page `#hash` or bare `#` (left
native), and the URL matches a route. `data-router-history="replace"` replaces instead of pushing.
For opt-in sites: `links: '[data-page-link]'`.

### Writing an adapter

```js
const adapter = {
	reuse: true,                          // optional default for the reuse rule
	start(router) {},                     // listeners; router is the API below
	init(to, ctx) {},                     // optional, before the first page mounts
	load(to, { signal, ctx }) {},         // optional: fetch whatever the page needs
	commit(to, loaded, ctx) {},           // history (ctx.history: 'push' | 'replace' | false) and DOM
	hash(to, ctx) {},                     // optional
	fail(to, error, ctx) {},              // optional, default location.assign(to.url)
	go(url, options, router) {},          // optional: app.go goes here instead of router.navigate
	destroy() {},
}
```

Router API for adapters: `navigate(url, { trigger, history, direction, state, replace })`,
`match(url)`, `isSamePage(url)`, `context(to, options)`, `leave(ctx)`, `enter(ctx)`, `update(ctx)`,
`localize(path, locale)`, `isNavigating`, `app`.

`examples/adapters/barba.js` shows a router driven from outside: Barba fetches and swaps containers
and calls `router.leave` / `router.enter` from its transition hooks; same-page links bypass Barba
and go to `router.navigate`. It is an example and is not covered by the checks.

With vue-router (or any router that owns history), call the core from its hooks:

```js
const adapter = {
	reuse: true,
	start(router) {
		vueRouter.afterEach((to) => router.navigate(to.fullPath, { history: false, trigger: 'link' }))
	},
	go: (url) => vueRouter.push(url),
	destroy() {},
}
```

## Extras

### Preloader

```js
import { Preloader } from '@averyano/core/extras/preloader'

const preloader = app.add(new Preloader({ element: '.preloader', selector: '[data-pre]', minDuration: 600 }))
preloader.on('progress', (p) => bar.style.transform = `scaleX(${p})`)
await preloader.load(document.querySelector('.content'))
```

Loads every `[data-pre]` inside `root` (`data-pre-webp` wins when present), then sets `src` on
images and `background-image` on other elements and removes the attributes. Progress (0–1) goes to
the `progress` event, the `preloader:progress` bus event, `--progress` and `data-progress` (percent)
on the preloader element; `load()` resolves with the number of assets after `minDuration` ms at least
(`complete` / `preloader:complete`). A failed image counts as done. No animation of its own: style
`--progress` or listen to `progress`. With `fetchRouter`, call it in `hooks.beforeEnter` on the
new container.

## Migrating from 0.0.x

| 0.0.x | 0.1 |
|---|---|
| `new Avery({ loader: { pages, onLeave, beforeEnter, onEnter, afterEnter } })` | `new App({ routes, router: fetchRouter(), hooks: { beforeLeave, afterLeave, beforeEnter, afterEnter } })` |
| `pages: [{ page: this.home, url: ['/', '/home'] }]` | `routes: [{ path: ['/', '/home'], page: Home }]` |
| `{ url: '/store/:id', data }` (id checked against data) | `{ path: '/store/:id' }`, read `to.params.id` |
| `GlobalHandler.registerResize/Create/Destroy` | lifecycle methods on the component tree |
| `NodeEmitter` `$on` / `$emit` (no way to unsubscribe) | same names, `$on` returns `off` and is removed on destroy |
| `Component` queried in the constructor | queried on mount; `refresh()` re-queries |
| `Page.show()` / `hide()` (hide never resolved) | async `show(ctx)` / `hide(ctx)` |
| links needed `[data-page-link]` | all internal links by default; `links: '[data-page-link]'` keeps opt-in |
| `[data-element-link]`, `scrollTo` events | `#hash` links (native) or `app.go('#id')` |
| `window.LOCALES` global | `locales` option |
| Preloader (gsap loading bar, `GlobalHandler.isWebpSupported`) | `extras/preloader`: no gsap, progress via events / `--progress`, webp always preferred |
| image hover effect, analytics, webp / detection utils | removed (site code; keep a copy in the site) |

## Development

```sh
bun install
bun run test        # vitest + happy-dom (unit)
bun run check       # builds examples/site, drives system Chrome through it (playwright-core)
bun run example     # examples/site on the Vite dev server
```
