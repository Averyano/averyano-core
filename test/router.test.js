import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { App, Page, compilePath, matchUrl, splitLocale, localize } from '../src/index.js'
import { compileRoutes } from '../src/router/match.js'

const origin = () => location.origin
const at = (path) => history.replaceState(null, '', path)
const tick = () => new Promise((r) => setTimeout(r, 0))
const deferred = () => {
	let resolve, reject
	const promise = new Promise((a, b) => ((resolve = a), (reject = b)))
	return { promise, resolve, reject }
}

const fakeAdapter = (extra = {}) => {
	const log = []
	return {
		log,
		start: vi.fn(),
		commit: vi.fn((to, loaded, ctx) => {
			log.push(['commit', to.pathname, loaded])
			if (ctx.history === 'push') history.pushState(null, '', to.url)
			if (ctx.history === 'replace') history.replaceState(null, '', to.url)
		}),
		fail: vi.fn(),
		destroy: vi.fn(),
		...extra,
	}
}

const recordingPage = (log, name) =>
	class extends Page {
		create() {
			log.push(`${name}:create`)
		}
		async show() {
			log.push(`${name}:show`)
		}
		async hide() {
			log.push(`${name}:hide`)
		}
		async onRoute(to, from) {
			log.push(`${name}:route ${from.pathname}→${to.pathname}`)
		}
		destroy() {
			if (this.isMounted) log.push(`${name}:destroy`)
			super.destroy()
		}
	}

let app
beforeEach(() => at('/'))
afterEach(() => {
	app?.destroy()
	app = null
})

describe('matching', () => {
	const routes = compileRoutes([
		{ path: '/', name: 'home' },
		{ path: '/projects/:id?', name: 'projects' },
		{ path: '/store/:cat/:item', name: 'item' },
		{ path: ['/about', '/info'], name: 'about' },
		{ path: '/files/*', name: 'files' },
		{ path: '*', name: 'notfound' },
	])
	const m = (url, opts) => matchUrl(url, routes, opts)

	test('root, static and multi-path routes', () => {
		expect(m('/').name).toBe('home')
		expect(m('/about').name).toBe('about')
		expect(m('/info/').name).toBe('about')
	})

	test('required and optional params, decoded', () => {
		expect(m('/projects').params).toEqual({})
		expect(m('/projects/warsaw').params).toEqual({ id: 'warsaw' })
		expect(m('/projects/warsaw/').params).toEqual({ id: 'warsaw' })
		expect(m('/store/a%20b/c').params).toEqual({ cat: 'a b', item: 'c' })
		expect(m('/store/a').name).toBe('notfound')
	})

	test('wildcards', () => {
		expect(m('/files/a/b.txt').params).toEqual({ wildcard: 'a/b.txt' })
		expect(m('/nope/deep').name).toBe('notfound')
	})

	test('query, hash, absolute url, other origins', () => {
		const r = m('/projects/x?a=1&b=2#top')
		expect(r.query).toEqual({ a: '1', b: '2' })
		expect(r.hash).toBe('#top')
		expect(r.url).toBe(`${origin()}/projects/x?a=1&b=2#top`)
		expect(m(`${origin()}/about`).name).toBe('about')
		expect(m('https://elsewhere.example/about')).toBe(null)
	})

	test('first declared route wins, no match without a wildcard', () => {
		const only = compileRoutes([{ path: '/a', name: 'a' }])
		expect(matchUrl('/b', only)).toBe(null)
		expect(compilePath('/a/:b').keys).toEqual(['b'])
	})

	test('locales are stripped before matching', () => {
		const locales = { codes: ['en', 'fr', 'ua'], fallback: 'en' }
		expect(m('/fr/projects/x', { locales })).toMatchObject({ name: 'projects', locale: 'fr', params: { id: 'x' } })
		expect(m('/fr', { locales })).toMatchObject({ name: 'home', locale: 'fr' })
		expect(m('/projects', { locales })).toMatchObject({ name: 'projects', locale: 'en' })
		expect(splitLocale('/ua/about', locales)).toEqual({ locale: 'ua', path: '/about' })
		expect(splitLocale('/about', null)).toEqual({ locale: null, path: '/about' })
	})

	test('localize builds prefixed paths', () => {
		const locales = { codes: ['en', 'fr'], fallback: 'en' }
		expect(localize('/about', 'fr', locales)).toBe('/fr/about')
		expect(localize('/', 'fr', locales)).toBe('/fr')
		expect(localize('/fr/about', 'en', locales)).toBe('/about')
		expect(localize('/about', 'en', { ...locales, prefixFallback: true })).toBe('/en/about')
		expect(localize('/about', 'fr', null)).toBe('/about')
	})
})

describe('navigation', () => {
	test('start mounts the page for the current url, applies the title, runs enter hooks', async () => {
		at('/projects/warsaw')
		const log = []
		const Projects = recordingPage(log, 'projects')
		const hooks = { beforeEnter: vi.fn(), afterEnter: vi.fn() }
		app = new App({
			ticker: false,
			hooks,
			router: fakeAdapter(),
			routes: [{ path: '/projects/:id?', page: Projects, name: 'projects', title: (to) => `P ${to.params.id}` }],
		})
		await app.start()
		expect(log).toEqual(['projects:create', 'projects:show'])
		expect(app.page).toBeInstanceOf(Projects)
		expect(app.page.template).toBe('projects')
		expect(app.route.params.id).toBe('warsaw')
		expect(document.title).toBe('P warsaw')
		expect(hooks.beforeEnter.mock.calls[0][0]).toMatchObject({ initial: true, trigger: 'initial' })
		expect(hooks.afterEnter).toHaveBeenCalledTimes(1)
	})

	test('another page: load starts with leave, then commit, then enter', async () => {
		const log = []
		const hide = deferred()
		class Home extends recordingPage(log, 'home') {
			async hide() {
				log.push('home:hide')
				await hide.promise
			}
		}
		const About = recordingPage(log, 'about')
		const adapter = fakeAdapter({
			load: vi.fn(async (to) => {
				log.push('load')
				return 'html'
			}),
		})
		adapter.commit.mockImplementation((to, loaded, ctx) => {
			log.push(`commit ${loaded}`)
			history.pushState(null, '', to.url)
		})
		const hooks = Object.fromEntries(
			['beforeLeave', 'afterLeave', 'beforeEnter', 'afterEnter'].map((name) => [name, () => log.push(name)]),
		)
		app = new App({
			ticker: false,
			router: adapter,
			hooks,
			routes: [
				{ path: '/', page: Home },
				{ path: '/about', page: About, title: 'About' },
			],
		})
		await app.start()
		log.length = 0
		const done = app.go('/about')
		await tick()
		expect(log).toEqual(['beforeLeave', 'load', 'home:hide'])
		hide.resolve()
		await done
		expect(log).toEqual([
			'beforeLeave',
			'load',
			'home:hide',
			'afterLeave',
			'home:destroy',
			'commit html',
			'about:create',
			'beforeEnter',
			'about:show',
			'afterEnter',
		])
		expect(location.pathname).toBe('/about')
		expect(document.title).toBe('About')
		expect(app.page).toBeInstanceOf(About)
	})

	test('same page on another route calls onRoute and keeps the instance', async () => {
		const log = []
		const Projects = recordingPage(log, 'projects')
		app = new App({
			ticker: false,
			router: fakeAdapter(),
			routes: [
				{ path: '/', page: Projects },
				{ path: '/projects/:id', page: Projects },
			],
		})
		await app.start()
		const page = app.page
		const onRoute = vi.fn()
		app.on('route', onRoute)
		await app.go('/projects/greece')
		await app.go('/projects/london')
		expect(app.page).toBe(page)
		expect(log).toEqual(['projects:create', 'projects:show', 'projects:route /→/projects/greece', 'projects:route /projects/greece→/projects/london'])
		expect(page.route.params.id).toBe('london')
		expect(onRoute).toHaveBeenCalledTimes(2)
		expect(location.pathname).toBe('/projects/london')
	})

	test('an adapter that loads documents remounts the page unless the route says reuse', async () => {
		const log = []
		const Item = recordingPage(log, 'item')
		const adapter = fakeAdapter({ load: async () => '' })
		app = new App({ ticker: false, router: adapter, routes: [{ path: '/item/:id?', page: Item }] })
		at('/item')
		await app.start()
		await app.go('/item/1')
		expect(log).toEqual(['item:create', 'item:show', 'item:hide', 'item:destroy', 'item:create', 'item:show'])
		app.destroy()
		log.length = 0
		app = new App({ ticker: false, router: adapter, routes: [{ path: '/item/:id?', page: Item, reuse: true }] })
		at('/item')
		await app.start()
		await app.go('/item/2')
		expect(log).toEqual(['item:create', 'item:show', 'item:route /item→/item/2'])
	})

	test('hash-only change and same url skip the lifecycle', async () => {
		const log = []
		const adapter = fakeAdapter({ hash: vi.fn() })
		app = new App({ ticker: false, router: adapter, routes: [{ path: '/', page: recordingPage(log, 'home') }] })
		await app.start()
		const onHash = vi.fn()
		const onSame = vi.fn()
		app.on('hash', onHash)
		app.on('same', onSame)
		await app.go('/#part')
		await app.go('/#part')
		expect(adapter.hash).toHaveBeenCalledTimes(1)
		expect(onHash).toHaveBeenCalledTimes(1)
		expect(onSame).toHaveBeenCalledTimes(1)
		expect(app.route.hash).toBe('#part')
		expect(log).toEqual(['home:create', 'home:show'])
	})

	test('navigations are serialized; only the latest waiting one runs', async () => {
		const log = []
		const gate = deferred()
		class Slow extends recordingPage(log, 'a') {
			async hide() {
				log.push('a:hide')
				await gate.promise
			}
		}
		app = new App({
			ticker: false,
			router: fakeAdapter(),
			routes: [
				{ path: '/', page: Slow },
				{ path: '/b', page: recordingPage(log, 'b') },
				{ path: '/c', page: recordingPage(log, 'c') },
				{ path: '/d', page: recordingPage(log, 'd') },
			],
		})
		await app.start()
		const first = app.go('/b')
		await tick()
		expect(app.router.isNavigating).toBe(true)
		const second = app.go('/c')
		const third = app.go('/d')
		expect(await second).toEqual({ superseded: true })
		gate.resolve()
		await first
		await third
		expect(log.filter((l) => l.endsWith(':create'))).toEqual(['a:create', 'b:create', 'd:create'])
		expect(location.pathname).toBe('/d')
		expect(app.router.isNavigating).toBe(false)
	})

	test('onRoute promise holds the next navigation', async () => {
		const gate = deferred()
		const seen = []
		class P extends Page {
			async onRoute(to) {
				seen.push(`start ${to.params.id}`)
				if (to.params.id === '1') await gate.promise
				seen.push(`end ${to.params.id}`)
			}
		}
		app = new App({ ticker: false, router: fakeAdapter(), routes: [{ path: '/:id?', page: P }] })
		await app.start()
		const a = app.go('/1')
		await tick()
		const b = app.go('/2')
		await tick()
		expect(seen).toEqual(['start 1'])
		gate.resolve()
		await a
		await b
		expect(seen).toEqual(['start 1', 'end 1', 'start 2', 'end 2'])
	})

	test('a failed load goes to adapter.fail and unlocks', async () => {
		const adapter = fakeAdapter({
			load: vi.fn(async (to) => {
				if (to.pathname === '/broken') throw new Error('500')
				return ''
			}),
		})
		app = new App({
			ticker: false,
			router: adapter,
			routes: [
				{ path: '/', page: Page },
				{ path: '/broken', page: Page },
				{ path: '/ok', page: Page },
			],
		})
		await app.start()
		const result = await app.go('/broken')
		expect(result.failed).toBe(true)
		expect(adapter.fail).toHaveBeenCalledTimes(1)
		expect(adapter.fail.mock.calls[0][1].message).toBe('500')
		await app.go('/ok')
		expect(location.pathname).toBe('/ok')
	})

	test('no matching route goes to fail', async () => {
		const adapter = fakeAdapter()
		app = new App({ ticker: false, router: adapter, routes: [{ path: '/', page: Page }] })
		await app.start()
		await app.go('/missing')
		expect(adapter.fail.mock.calls[0][0].url).toBe(`${origin()}/missing`)
	})

	test('errors in pages reach hooks.error and the error event, and unlock', async () => {
		class Broken extends Page {
			async show() {
				throw new Error('show failed')
			}
		}
		const onError = vi.fn()
		const hookError = vi.fn()
		app = new App({
			ticker: false,
			router: fakeAdapter(),
			hooks: { error: hookError },
			routes: [
				{ path: '/', page: Page },
				{ path: '/broken', page: Broken },
				{ path: '/fine', page: Page },
			],
		})
		app.on('error', onError)
		await app.start()
		await app.go('/broken')
		expect(hookError.mock.calls[0][0].message).toBe('show failed')
		expect(onError).toHaveBeenCalledTimes(1)
		await app.go('/fine')
		expect(location.pathname).toBe('/fine')
	})

	test('unhandled errors are logged', async () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
		class Broken extends Page {
			create() {
				throw new Error('create failed')
			}
		}
		app = new App({ ticker: false, router: fakeAdapter(), routes: [{ path: '/', page: Broken }] })
		await app.start()
		expect(spy).toHaveBeenCalled()
		spy.mockRestore()
	})

	test('lazy pages load once; page instances are remounted', async () => {
		const log = []
		const About = recordingPage(log, 'about')
		const loader = vi.fn(async () => ({ default: About }))
		const home = new (recordingPage(log, 'home'))()
		app = new App({
			ticker: false,
			router: fakeAdapter({ load: async () => '' }),
			routes: [
				{ path: '/', page: home },
				{ path: '/about', page: loader },
			],
		})
		await app.start()
		await app.go('/about')
		await app.go('/')
		await app.go('/about')
		expect(loader).toHaveBeenCalledTimes(1)
		expect(app.page).toBeInstanceOf(About)
		expect(log.filter((l) => l === 'home:create')).toHaveLength(2)
	})

	test('go uses adapter.go when given; the default adapter does a full page load', async () => {
		const go = vi.fn()
		app = new App({ ticker: false, router: fakeAdapter({ go }), routes: [{ path: '/', page: Page }] })
		await app.start()
		app.go('/x', { replace: true })
		expect(go.mock.calls[0].slice(0, 2)).toEqual(['/x', { replace: true }])
		app.destroy()

		const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
		app = new App({ ticker: false, routes: [{ path: '/', page: Page }] })
		await app.start()
		expect(app.page).toBeInstanceOf(Page)
		app.go('/elsewhere')
		expect(assign).toHaveBeenCalledWith('/elsewhere')
		assign.mockRestore()
	})

	test('isSamePage tells whether a url keeps the current page', async () => {
		class A extends Page {}
		app = new App({
			ticker: false,
			router: fakeAdapter(),
			routes: [
				{ path: '/a/:id?', page: A },
				{ path: '/b', page: Page },
			],
		})
		at('/a')
		await app.start()
		expect(app.router.isSamePage('/a/2')).toBe(true)
		expect(app.router.isSamePage('/b')).toBe(false)
		expect(app.router.isSamePage('/zzz')).toBe(false)
	})

	test('destroy drops a waiting navigation and calls adapter.destroy', async () => {
		const gate = deferred()
		class Slow extends Page {
			async hide() {
				await gate.promise
			}
		}
		const adapter = fakeAdapter()
		app = new App({
			ticker: false,
			router: adapter,
			routes: [
				{ path: '/', page: Slow },
				{ path: '/b', page: Page },
				{ path: '/c', page: Page },
			],
		})
		await app.start()
		app.go('/b')
		await tick()
		const waiting = app.go('/c')
		app.destroy()
		expect(await waiting).toEqual({ superseded: true })
		expect(adapter.destroy).toHaveBeenCalled()
		gate.resolve()
		app = null
	})

	test('a throwing error hook does not lock the router', async () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
		class Broken extends Page {
			async show() {
				throw new Error('show')
			}
		}
		app = new App({
			ticker: false,
			router: fakeAdapter(),
			hooks: {
				error: () => {
					throw new Error('hook')
				},
			},
			routes: [
				{ path: '/', page: Page },
				{ path: '/broken', page: Broken },
				{ path: '/fine', page: Page },
			],
		})
		await app.start()
		await app.go('/broken')
		await app.go('/fine')
		expect(location.pathname).toBe('/fine')
		expect(app.router.isNavigating).toBe(false)
		spy.mockRestore()
	})

	test('a navigation started from beforeLeave waits for the running one', async () => {
		const log = []
		let redirected = false
		app = new App({
			ticker: false,
			router: fakeAdapter(),
			hooks: {
				beforeLeave: (ctx) => {
					if (!redirected && ctx.to.pathname === '/b') {
						redirected = true
						app.go('/c')
					}
				},
			},
			routes: [
				{ path: '/', page: recordingPage(log, 'a') },
				{ path: '/b', page: recordingPage(log, 'b') },
				{ path: '/c', page: recordingPage(log, 'c') },
			],
		})
		await app.start()
		await app.go('/b')
		await tick()
		await tick()
		expect(log.filter((l) => l.endsWith(':create'))).toEqual(['a:create', 'b:create', 'c:create'])
		expect(app.page.isMounted).toBe(true)
		expect(location.pathname).toBe('/c')
	})

	test('replace: true replaces the history entry', async () => {
		const adapter = fakeAdapter()
		app = new App({ ticker: false, router: adapter, routes: [{ path: '/:id?', page: Page }] })
		await app.start()
		await app.go('/x', { replace: true })
		expect(adapter.commit.mock.calls.at(-1)[2].history).toBe('replace')
	})

	test('a lazy page that fails to load goes to fail', async () => {
		const adapter = fakeAdapter()
		app = new App({
			ticker: false,
			router: adapter,
			routes: [
				{ path: '/', page: Page },
				{
					path: '/lazy',
					page: async () => {
						throw new Error('chunk')
					},
				},
			],
		})
		await app.start()
		const result = await app.go('/lazy')
		expect(result.failed).toBe(true)
		expect(adapter.fail.mock.calls[0][1].message).toBe('chunk')
		expect(adapter.commit).not.toHaveBeenCalled()
	})

	test('destroy during a navigation stops it before the next page mounts', async () => {
		const gate = deferred()
		const created = vi.fn()
		class Next extends Page {
			create = created
		}
		app = new App({
			ticker: false,
			router: fakeAdapter({ load: () => gate.promise }),
			routes: [
				{ path: '/', page: Page },
				{ path: '/next', page: Next },
			],
		})
		await app.start()
		const pending = app.go('/next')
		await tick()
		app.destroy()
		gate.resolve('')
		expect((await pending).cancelled).toBe(true)
		expect(created).not.toHaveBeenCalled()
		expect(app.page).toBe(null)
		expect(await app.go('/next')).toEqual({ cancelled: true })
		app = null
	})

	test('an unmatched first url emits notfound', async () => {
		at('/nowhere')
		const notfound = vi.fn()
		app = new App({ ticker: false, router: fakeAdapter(), routes: [{ path: '/', page: Page }] })
		app.on('notfound', notfound)
		await app.start()
		expect(notfound).toHaveBeenCalledWith({ url: `${origin()}/nowhere` })
		expect(app.page).toBe(null)
	})

	test('a destroyed app cannot start again', async () => {
		app = new App({ ticker: false })
		await app.start()
		app.destroy()
		await expect(app.start()).rejects.toThrow(/destroyed/)
		app = null
	})

	test('static segments with non-ascii characters match the encoded pathname', () => {
		const routes = compileRoutes([{ path: '/café/:id', name: 'cafe' }])
		expect(matchUrl('/caf%C3%A9/1', routes)).toMatchObject({ name: 'cafe', params: { id: '1' } })
		expect(matchUrl('/café/2', routes)).toMatchObject({ name: 'cafe', params: { id: '2' } })
	})
})
